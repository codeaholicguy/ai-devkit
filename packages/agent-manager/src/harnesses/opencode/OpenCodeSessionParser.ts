import type { ConversationMessage, ConversationOptions } from "../../adapters/AgentAdapter.js";
import { sliceTail } from "../../utils/jsonlTail.js";
import type Database from "better-sqlite3";
import { sessionUsesV2Messages } from "./OpenCodeSchema.js";

export interface OpenCodeSessionStats {
  lastRole: string | null;
  lastTimeUpdated: number;
  /** OpenCode writes `time.completed` on the assistant message only when the turn finishes. */
  lastAssistantCompleted: boolean;
  lastAssistantErrored: boolean;
  summary: string;
}

interface OpenCodePartData {
  type?: string;
  text?: string;
  reasoning?: string;
  tool?: string;
  name?: string;
}

const EMPTY_STATS: OpenCodeSessionStats = {
  lastRole: null,
  lastTimeUpdated: 0,
  lastAssistantCompleted: false,
  lastAssistantErrored: false,
  summary: "",
};

export class OpenCodeSessionParser {
  getConversation(
    db: Database.Database,
    sessionId: string,
    options?: ConversationOptions,
  ): ConversationMessage[] {
    if (sessionUsesV2Messages(db, sessionId)) {
      return this.getConversationV2(db, sessionId, options);
    }
    return this.getConversationLegacy(db, sessionId, options);
  }

  getSessionStats(db: Database.Database, sessionId: string): OpenCodeSessionStats {
    if (sessionUsesV2Messages(db, sessionId)) {
      return this.getSessionStatsV2(db, sessionId);
    }
    return this.getSessionStatsLegacy(db, sessionId);
  }

  private getConversationLegacy(
    db: Database.Database,
    sessionId: string,
    options?: ConversationOptions,
  ): ConversationMessage[] {
    const verbose = options?.verbose ?? false;

    try {
      const rows = db
        .prepare<[string], { role: string; partData: string; timeCreated: number }>(`
                SELECT json_extract(m.data, '$.role') AS role,
                       p.data AS partData,
                       p.time_created AS timeCreated
                FROM part p
                JOIN message m ON p.message_id = m.id
                WHERE p.session_id = ?
                ORDER BY p.time_created ASC
            `)
        .all(sessionId);

      const messages: ConversationMessage[] = [];

      for (const row of rows) {
        const partData = this.parsePartData(row.partData);
        if (!partData) continue;

        this.appendPartMessage(
          messages,
          row.role === "user" ? "user" : "assistant",
          partData,
          verbose,
        );
      }

      return sliceTail(messages, options?.tail);
    } catch {
      return [];
    }
  }

  private getConversationV2(
    db: Database.Database,
    sessionId: string,
    options?: ConversationOptions,
  ): ConversationMessage[] {
    const verbose = options?.verbose ?? false;

    try {
      const rows = db
        .prepare<[string], { messageId: string; type: string; data: string }>(`
                SELECT id AS messageId, type, data
                FROM session_message
                WHERE session_id = ?
                ORDER BY seq ASC
            `)
        .all(sessionId);

      const messages: ConversationMessage[] = [];

      for (const row of rows) {
        const payload = this.parsePartData(row.data) ?? {};
        if (row.type === "user" && payload.text) {
          messages.push({ role: "user", content: payload.text });
          continue;
        }
        if (row.type !== "assistant") continue;

        const items = this.loadAssistantItems(db, sessionId, row.messageId, payload);
        for (const item of items) {
          this.appendPartMessage(messages, "assistant", item, verbose);
        }
      }

      return sliceTail(messages, options?.tail);
    } catch {
      return [];
    }
  }

  private loadAssistantItems(
    db: Database.Database,
    sessionId: string,
    messageId: string,
    payload: OpenCodePartData & { content?: unknown },
  ): OpenCodePartData[] {
    const content = payload.content;
    if (Array.isArray(content) && content.length > 0) {
      return content
        .map((item) =>
          typeof item === "object" && item != null ? (item as OpenCodePartData) : null,
        )
        .filter((item): item is OpenCodePartData => item != null);
    }

    try {
      const parts = db
        .prepare<[string, string], { type: string; data: string }>(`
                SELECT type, data
                FROM session_part
                WHERE session_id = ? AND message_id = ?
                ORDER BY ordinal ASC
            `)
        .all(sessionId, messageId);

      return parts.map((part) => {
        const data = this.parsePartData(part.data) ?? {};
        return { ...data, type: part.type || data.type };
      });
    } catch {
      return [];
    }
  }

  private appendPartMessage(
    messages: ConversationMessage[],
    role: "user" | "assistant",
    partData: OpenCodePartData,
    verbose: boolean,
  ): void {
    if (partData.type === "text" && partData.text) {
      messages.push({ role, content: partData.text });
    } else if (partData.type === "reasoning" && verbose) {
      const text = partData.reasoning || partData.text || "";
      if (text) messages.push({ role: "assistant", content: `[thinking] ${text}` });
    } else if (partData.type === "tool" && verbose) {
      const toolName = partData.tool || partData.name || "tool";
      messages.push({ role: "assistant", content: `[tool: ${toolName}]` });
    }
  }

  private getSessionStatsLegacy(db: Database.Database, sessionId: string): OpenCodeSessionStats {
    try {
      const last = db
        .prepare<[string], { role: string; timeUpdated: number }>(`
                SELECT json_extract(data, '$.role') AS role,
                       time_updated AS timeUpdated
                FROM message
                WHERE session_id = ?
                ORDER BY time_created DESC
                LIMIT 1
            `)
        .get(sessionId);

      const heartbeat = db
        .prepare<[string], { maxUpdated: number }>(`
                SELECT MAX(time_updated) AS maxUpdated FROM message WHERE session_id = ?
            `)
        .get(sessionId);

      const lastAssistant = db
        .prepare<
          [string],
          {
            completed: number | null;
            errored: number | null;
          }
        >(`
                SELECT json_extract(data, '$.time.completed') AS completed,
                       json_extract(data, '$.time.error') AS errored
                FROM message
                WHERE session_id = ? AND json_extract(data, '$.role') = 'assistant'
                ORDER BY time_created DESC
                LIMIT 1
            `)
        .get(sessionId);

      const first = db
        .prepare<[string], { text: string }>(`
                SELECT json_extract(p.data, '$.text') AS text
                FROM part p
                JOIN message m ON p.message_id = m.id
                WHERE p.session_id = ?
                  AND json_extract(m.data, '$.role') = 'user'
                  AND json_extract(p.data, '$.type') = 'text'
                  AND json_extract(p.data, '$.text') IS NOT NULL
                ORDER BY p.time_created ASC
                LIMIT 1
            `)
        .get(sessionId);

      return {
        lastRole: last?.role ?? null,
        lastTimeUpdated: heartbeat?.maxUpdated ?? last?.timeUpdated ?? 0,
        lastAssistantCompleted: lastAssistant?.completed != null,
        lastAssistantErrored: lastAssistant?.errored != null,
        summary: first?.text?.trim() ?? "",
      };
    } catch {
      return EMPTY_STATS;
    }
  }

  private getSessionStatsV2(db: Database.Database, sessionId: string): OpenCodeSessionStats {
    try {
      const last = db
        .prepare<[string], { type: string; timeUpdated: number; data: string }>(`
                SELECT type, time_updated AS timeUpdated, data
                FROM session_message
                WHERE session_id = ?
                ORDER BY seq DESC
                LIMIT 1
            `)
        .get(sessionId);

      const heartbeat = db
        .prepare<[string], { maxUpdated: number }>(`
                SELECT MAX(time_updated) AS maxUpdated FROM session_message WHERE session_id = ?
            `)
        .get(sessionId);

      const lastAssistant = db
        .prepare<[string], { messageId: string; data: string }>(`
                SELECT id AS messageId, data
                FROM session_message
                WHERE session_id = ? AND type = 'assistant'
                ORDER BY seq DESC
                LIMIT 1
            `)
        .get(sessionId);

      const first = db
        .prepare<[string], { text: string }>(`
                SELECT json_extract(data, '$.text') AS text
                FROM session_message
                WHERE session_id = ? AND type = 'user'
                ORDER BY seq ASC
                LIMIT 1
            `)
        .get(sessionId);

      const status = this.v2StatusFromLast(
        last?.type,
        last ? JSON.parse(last.data) : null,
        lastAssistant ? JSON.parse(lastAssistant.data) : null,
      );

      let lastAssistantCompleted = status.lastAssistantCompleted;
      if (last?.type === "idle" && lastAssistantCompleted && lastAssistant) {
        const payload = JSON.parse(lastAssistant.data) as OpenCodePartData & {
          content?: unknown;
        };
        const items = this.loadAssistantItems(db, sessionId, lastAssistant.messageId, payload);
        const hasText = items.some((item) => item.type === "text" && Boolean(item.text?.trim()));
        if (!hasText) {
          lastAssistantCompleted = false;
        }
      }

      return {
        lastRole: status.lastRole,
        lastTimeUpdated: heartbeat?.maxUpdated ?? last?.timeUpdated ?? 0,
        lastAssistantCompleted,
        lastAssistantErrored: status.lastAssistantErrored,
        summary: first?.text?.trim() ?? "",
      };
    } catch {
      return EMPTY_STATS;
    }
  }

  private v2StatusFromLast(
    type: string | undefined,
    lastData: unknown,
    lastAssistantData: unknown,
  ): Pick<OpenCodeSessionStats, "lastRole" | "lastAssistantCompleted" | "lastAssistantErrored"> {
    const data = (lastData ?? {}) as Record<string, unknown>;
    const assistant = (lastAssistantData ?? {}) as Record<string, unknown>;
    const assistantTime = assistant.time as Record<string, unknown> | undefined;

    if (type === "idle") {
      const outcome = data.outcome;
      return {
        lastRole: "assistant",
        lastAssistantCompleted: outcome === "succeeded",
        lastAssistantErrored: outcome === "failed" || outcome === "interrupted",
      };
    }
    if (type === "assistant") {
      const time = data.time as Record<string, unknown> | undefined;
      return {
        lastRole: "assistant",
        lastAssistantCompleted: time?.completed != null,
        lastAssistantErrored: data.error != null,
      };
    }
    if (type === "user") {
      return {
        lastRole: "user",
        lastAssistantCompleted: false,
        lastAssistantErrored: false,
      };
    }
    return {
      lastRole: type ?? null,
      lastAssistantCompleted: assistantTime?.completed != null,
      lastAssistantErrored: assistant.error != null,
    };
  }

  private parsePartData(partData: string): OpenCodePartData | null {
    try {
      return JSON.parse(partData) as OpenCodePartData;
    } catch {
      return null;
    }
  }
}
