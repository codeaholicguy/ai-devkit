import Database from "better-sqlite3";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AgentStatus, type ProcessInfo } from "../../../src/adapters/AgentAdapter.js";
import { OpenCodeAdapter } from "../../../src/harnesses/opencode/OpenCodeAdapter.js";

describe("OpenCodeAdapter", () => {
  let adapter: OpenCodeAdapter;
  let tmpDir: string;
  let dbPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-adapter-test-"));
    dbPath = path.join(tmpDir, "opencode.db");
    adapter = new OpenCodeAdapter(dbPath);
  });

  afterEach(() => {
    adapter.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("detects opencode executables", () => {
    expect(adapter.canHandle({ pid: 1, command: "opencode", cwd: "/repo" })).toBe(true);
    expect(adapter.canHandle({ pid: 2, command: "/usr/bin/opencode.exe", cwd: "/repo" })).toBe(
      true,
    );
    expect(adapter.canHandle({ pid: 3, command: "node /repo/opencode-plugin.js" })).toBe(false);
  });

  it("returns process-only agents when the database is unavailable", async () => {
    const agents = await adapter.detectAgents({
      processes: [{ pid: 100, command: "opencode", cwd: "/repo", tty: "ttys001" }],
    });

    expect(agents).toEqual([
      expect.objectContaining({
        type: "opencode",
        status: AgentStatus.RUNNING,
        pid: 100,
        projectPath: "/repo",
        sessionId: "pid-100",
        summary: "OpenCode process running",
      }),
    ]);
  });

  it("maps matching OpenCode sessions to agents", async () => {
    const now = Date.now();
    writeDatabase(dbPath, {
      sessions: [{ id: "sess-001", directory: "/repo", timeCreated: now - 60_000 }],
      messages: [
        {
          id: "msg-user",
          sessionId: "sess-001",
          role: "user",
          timeCreated: now - 50_000,
          timeUpdated: now - 50_000,
        },
        {
          id: "msg-assistant",
          sessionId: "sess-001",
          role: "assistant",
          timeCreated: now - 30_000,
          timeUpdated: now - 30_000,
          completed: now - 20_000,
        },
      ],
      parts: [
        {
          messageId: "msg-user",
          sessionId: "sess-001",
          type: "text",
          text: "Refactor this module",
          timeCreated: now - 50_000,
        },
      ],
    });

    const process: ProcessInfo = {
      pid: 200,
      command: "opencode",
      cwd: "/repo",
      tty: "ttys002",
      startTime: new Date(now - 120_000),
    };
    const [agent] = await adapter.detectAgents({ processes: [process] });

    expect(agent).toMatchObject({
      type: "opencode",
      status: AgentStatus.WAITING,
      pid: 200,
      projectPath: "/repo",
      sessionId: "sess-001",
      summary: "Refactor this module",
      sessionFilePath: `${dbPath}::sess-001`,
    });
  });

  it("returns conversation messages for encoded OpenCode session refs", () => {
    writeDatabase(dbPath, {
      sessions: [{ id: "sess-abc", directory: "/repo", timeCreated: Date.now() }],
      messages: [
        {
          id: "msg-user",
          sessionId: "sess-abc",
          role: "user",
          timeCreated: 1000,
          timeUpdated: 1000,
        },
      ],
      parts: [
        {
          messageId: "msg-user",
          sessionId: "sess-abc",
          type: "text",
          text: "Hello agent",
          timeCreated: 1000,
        },
      ],
    });

    expect(adapter.getConversation(`${dbPath}::sess-abc`)).toEqual([
      { role: "user", content: "Hello agent" },
    ]);
    expect(adapter.getConversation("/not-an-opencode-ref")).toEqual([]);
  });

  it("keeps a second process process-only while the first holds the only session", async () => {
    const t = 50_000;
    writeDatabase(dbPath, {
      sessions: [{ id: "sess-a", directory: "/repo", timeCreated: t }],
      messages: [
        {
          id: "msg-user",
          sessionId: "sess-a",
          role: "user",
          timeCreated: t + 500,
          timeUpdated: t + 500,
        },
        {
          id: "msg-idle",
          sessionId: "sess-a",
          role: "assistant",
          timeCreated: t + 15_000,
          timeUpdated: t + 20_000,
          completed: t + 20_000,
        },
      ],
      parts: [
        {
          messageId: "msg-user",
          sessionId: "sess-a",
          type: "text",
          text: "ALPHA",
          timeCreated: t + 500,
        },
      ],
    });

    const processA: ProcessInfo = {
      pid: 101,
      command: "opencode",
      cwd: "/repo",
      startTime: new Date(t + 1_000),
    };
    const processB: ProcessInfo = {
      pid: 202,
      command: "opencode",
      cwd: "/repo",
      startTime: new Date(t + 10_000),
    };

    const agents = await adapter.detectAgents({ processes: [processA, processB] });
    const byPid = new Map(agents.map((agent) => [agent.pid, agent]));

    expect(byPid.get(101)?.sessionId).toBe("sess-a");
    expect(byPid.get(202)?.sessionId).toBe("pid-202");
    expect(byPid.get(202)?.sessionFilePath).toBeUndefined();
  });

  it("finds an exact session ID with a targeted database query", async () => {
    const now = Date.now();
    writeDatabase(dbPath, {
      sessions: [
        { id: "wanted", directory: "/repo", timeCreated: now },
        { id: "other", directory: "/other", timeCreated: now - 1_000 },
      ],
    });

    await expect(adapter.findSessionsById("wanted")).resolves.toEqual([
      expect.objectContaining({
        type: "opencode",
        sessionId: "wanted",
        sessionFilePath: `${dbPath}::wanted`,
      }),
    ]);
  });
});

function writeDatabase(
  filePath: string,
  data: {
    sessions: Array<{ id: string; directory: string; timeCreated: number }>;
    messages?: Array<{
      id: string;
      sessionId: string;
      role: string;
      timeCreated: number;
      timeUpdated: number;
      completed?: number;
    }>;
    parts?: Array<{
      messageId: string;
      sessionId: string;
      type: string;
      text?: string;
      reasoning?: string;
      tool?: string;
      timeCreated: number;
    }>;
  },
): void {
  const db = new Database(filePath);
  db.exec(`
    CREATE TABLE session (id TEXT, directory TEXT, time_created INTEGER);
    CREATE TABLE message (id TEXT, session_id TEXT, data TEXT, time_created INTEGER, time_updated INTEGER);
    CREATE TABLE part (message_id TEXT, session_id TEXT, data TEXT, time_created INTEGER);
  `);

  const insertSession = db.prepare(
    "INSERT INTO session (id, directory, time_created) VALUES (?, ?, ?)",
  );
  for (const session of data.sessions) {
    insertSession.run(session.id, session.directory, session.timeCreated);
  }

  const insertMessage = db.prepare(
    "INSERT INTO message (id, session_id, data, time_created, time_updated) VALUES (?, ?, ?, ?, ?)",
  );
  for (const message of data.messages ?? []) {
    insertMessage.run(
      message.id,
      message.sessionId,
      JSON.stringify({
        role: message.role,
        time: message.completed === undefined ? {} : { completed: message.completed },
      }),
      message.timeCreated,
      message.timeUpdated,
    );
  }

  const insertPart = db.prepare(
    "INSERT INTO part (message_id, session_id, data, time_created) VALUES (?, ?, ?, ?)",
  );
  for (const part of data.parts ?? []) {
    insertPart.run(
      part.messageId,
      part.sessionId,
      JSON.stringify({
        type: part.type,
        text: part.text,
        reasoning: part.reasoning,
        tool: part.tool,
      }),
      part.timeCreated,
    );
  }

  db.close();
}
