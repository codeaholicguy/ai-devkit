import type Database from "better-sqlite3";
import {
  normalizeOpenCodePrompt,
  OPENCODE_SEND_HINT_SLACK_MS,
  type OpenCodeSendHint,
} from "../../utils/opencode-send-hints.js";

export interface OpenCodeSessionRow {
  id: string;
  directory: string;
  timeCreated: number;
}

type SessionSource = "v2" | "legacy";

interface SessionCandidate extends OpenCodeSessionRow {
  source: SessionSource;
  activityMs: number;
}

function hasTable(db: Database.Database, name: string): boolean {
  const row = db
    .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { ok: number } | undefined;
  return row?.ok === 1;
}

/** True when this session's transcript lives in `session_message` (OpenCode 2.x). */
export function sessionUsesV2Messages(db: Database.Database, sessionId: string): boolean {
  if (!hasTable(db, "session_message")) return false;
  try {
    const row = db
      .prepare("SELECT 1 AS ok FROM session_message WHERE session_id = ? LIMIT 1")
      .get(sessionId) as { ok: number } | undefined;
    return row?.ok === 1;
  } catch {
    return false;
  }
}

function maxMessageActivity(
  db: Database.Database,
  sessionId: string,
  source: SessionSource,
): number | null {
  if (source === "v2" && hasTable(db, "session_message")) {
    try {
      const row = db
        .prepare("SELECT MAX(time_updated) AS mx FROM session_message WHERE session_id = ?")
        .get(sessionId) as { mx: number | null } | undefined;
      if (row?.mx != null) return row.mx;
    } catch {
      /* ignore */
    }
  }
  if (source === "legacy" && hasTable(db, "message")) {
    try {
      const row = db
        .prepare("SELECT MAX(time_updated) AS mx FROM message WHERE session_id = ?")
        .get(sessionId) as { mx: number | null } | undefined;
      if (row?.mx != null) return row.mx;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function candidateScore(candidate: SessionCandidate): number {
  if (candidate.activityMs > 0) return candidate.activityMs;
  if (candidate.source === "v2") return candidate.timeCreated;
  return 0;
}

function legacySessionIdsWithV2Messages(db: Database.Database): Set<string> {
  const ids = new Set<string>();
  if (!hasTable(db, "session_message") || !hasTable(db, "session")) return ids;
  try {
    const rows = db
      .prepare(
        `SELECT DISTINCT sm.session_id AS id
         FROM session_message sm
         INNER JOIN session s ON s.id = sm.session_id`,
      )
      .all() as Array<{ id: string }>;
    for (const row of rows) ids.add(row.id);
  } catch {
    /* ignore */
  }
  return ids;
}

function listCandidatesForDirectory(db: Database.Database, directory: string): SessionCandidate[] {
  const skipLegacy = legacySessionIdsWithV2Messages(db);
  const out: SessionCandidate[] = [];

  if (hasTable(db, "session_v2")) {
    try {
      const rows = db
        .prepare("SELECT id, directory, time_created FROM session_v2 WHERE directory = ?")
        .all(directory) as Array<{ id: string; directory: string; time_created: number }>;
      for (const row of rows) {
        const activity = maxMessageActivity(db, row.id, "v2") ?? row.time_created;
        out.push({
          id: row.id,
          directory: row.directory,
          timeCreated: row.time_created,
          source: "v2",
          activityMs: activity,
        });
      }
    } catch {
      /* ignore */
    }
  }

  if (hasTable(db, "session")) {
    try {
      const rows = db
        .prepare("SELECT id, directory, time_created FROM session WHERE directory = ?")
        .all(directory) as Array<{ id: string; directory: string; time_created: number }>;
      for (const row of rows) {
        if (skipLegacy.has(row.id)) continue;
        const activity = maxMessageActivity(db, row.id, "legacy") ?? 0;
        out.push({
          id: row.id,
          directory: row.directory,
          timeCreated: row.time_created,
          source: "legacy",
          activityMs: activity,
        });
      }
    } catch {
      /* ignore */
    }
  }

  return out;
}

function pickBestCandidate(candidates: SessionCandidate[]): SessionCandidate | null {
  if (candidates.length === 0) return null;
  return candidates.reduce((best, cur) => {
    const bestScore = candidateScore(best);
    const curScore = candidateScore(cur);
    if (curScore > bestScore) return cur;
    if (curScore < bestScore) return best;
    if (cur.timeCreated > best.timeCreated) return cur;
    if (cur.timeCreated < best.timeCreated) return best;
    return cur.source === "v2" ? cur : best;
  });
}

export function findNewestSessionForDirectory(
  db: Database.Database,
  directory: string,
): OpenCodeSessionRow | null {
  const best = pickBestCandidate(listCandidatesForDirectory(db, directory));
  if (!best) return null;
  return { id: best.id, directory: best.directory, timeCreated: best.timeCreated };
}

/** Session rows that may belong to a process that started at `processStartMs`. */
export function sessionAttributableToProcess(
  candidate: SessionCandidate,
  processStartMs: number,
): boolean {
  if (candidate.timeCreated >= processStartMs) {
    return true;
  }
  return candidate.activityMs >= processStartMs;
}

export interface OpenCodeProcessSessionProbe {
  pid: number;
  cwd: string;
  startTimeMs: number;
}

export interface AssignOpenCodeSessionsOptions {
  /** Prompts the CLI recently sent to a process (strongest session ownership signal). */
  sendHints?: readonly OpenCodeSendHint[];
}

interface FirstUserMessage {
  text: string;
  timeMs: number;
}

function firstUserMessage(db: Database.Database, sessionId: string): FirstUserMessage | null {
  if (sessionUsesV2Messages(db, sessionId) && hasTable(db, "session_message")) {
    try {
      const row = db
        .prepare(
          `SELECT json_extract(data, '$.text') AS text, time_created AS timeMs
           FROM session_message
           WHERE session_id = ? AND type = 'user'
           ORDER BY seq ASC
           LIMIT 1`,
        )
        .get(sessionId) as { text: string | null; timeMs: number } | undefined;
      if (row?.text != null && row.text.length > 0) {
        return { text: row.text, timeMs: row.timeMs };
      }
    } catch {
      /* fall through */
    }
  }
  if (hasTable(db, "part") && hasTable(db, "message")) {
    try {
      const row = db
        .prepare(
          `SELECT json_extract(p.data, '$.text') AS text, p.time_created AS timeMs
           FROM part p
           JOIN message m ON p.message_id = m.id
           WHERE p.session_id = ?
             AND json_extract(m.data, '$.role') = 'user'
             AND json_extract(p.data, '$.type') = 'text'
             AND json_extract(p.data, '$.text') IS NOT NULL
           ORDER BY p.time_created ASC
           LIMIT 1`,
        )
        .get(sessionId) as { text: string | null; timeMs: number } | undefined;
      if (row?.text != null && row.text.length > 0) {
        return { text: row.text, timeMs: row.timeMs };
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

function sessionCreatedAfterProcessStart(
  candidate: SessionCandidate,
  processStartMs: number,
): boolean {
  return candidate.timeCreated >= processStartMs;
}

function processesWithSessionCreatedAfterStart(
  candidate: SessionCandidate,
  procs: OpenCodeProcessSessionProbe[],
  usedPids: Set<number>,
): OpenCodeProcessSessionProbe[] {
  return procs.filter(
    (proc) =>
      !usedPids.has(proc.pid) &&
      sessionAttributableToProcess(candidate, proc.startTimeMs) &&
      sessionCreatedAfterProcessStart(candidate, proc.startTimeMs),
  );
}

function unassignedSessionsWithAttributableProcess(
  candidates: SessionCandidate[],
  procs: OpenCodeProcessSessionProbe[],
  usedPids: Set<number>,
  usedSessions: Set<string>,
): number {
  let count = 0;
  for (const candidate of candidates) {
    if (usedSessions.has(candidate.id)) continue;
    const hasProc = procs.some(
      (proc) =>
        !usedPids.has(proc.pid) &&
        sessionAttributableToProcess(candidate, proc.startTimeMs),
    );
    if (hasProc) count++;
  }
  return count;
}

function isUniqueClosestProcessForSession(
  candidate: SessionCandidate,
  proc: OpenCodeProcessSessionProbe,
  competitors: OpenCodeProcessSessionProbe[],
): boolean {
  const targetDelta = Math.abs(candidate.timeCreated - proc.startTimeMs);
  const competitorDeltas = competitors.map((p) =>
    Math.abs(candidate.timeCreated - p.startTimeMs),
  );
  const minDelta = Math.min(...competitorDeltas);
  if (targetDelta !== minDelta) return false;
  return competitorDeltas.filter((d) => d === minDelta).length === 1;
}

function processMayClaimSessionByStartTime(
  candidate: SessionCandidate,
  proc: OpenCodeProcessSessionProbe,
  procs: OpenCodeProcessSessionProbe[],
  usedPids: Set<number>,
  usedSessions: Set<string>,
  candidates: SessionCandidate[],
): boolean {
  const competitors = processesWithSessionCreatedAfterStart(candidate, procs, usedPids);
  if (competitors.length <= 1) return true;

  if (
    unassignedSessionsWithAttributableProcess(candidates, procs, usedPids, usedSessions) < 2
  ) {
    return false;
  }

  return isUniqueClosestProcessForSession(candidate, proc, competitors);
}

function assignBySendHints(
  db: Database.Database,
  procs: OpenCodeProcessSessionProbe[],
  candidates: SessionCandidate[],
  hints: readonly OpenCodeSendHint[],
): Map<number, OpenCodeSessionRow> {
  const assigned = new Map<number, OpenCodeSessionRow>();
  const usedPids = new Set<number>();
  const usedSessions = new Set<string>();
  const firstUserCache = new Map<string, FirstUserMessage | null>();

  const sortedHints = [...hints].sort((a, b) => a.sentAtMs - b.sentAtMs || a.pid - b.pid);

  for (const hint of sortedHints) {
    if (usedPids.has(hint.pid)) continue;
    const proc = procs.find((p) => p.pid === hint.pid && p.cwd === hint.cwd);
    if (!proc || usedPids.has(proc.pid)) continue;

    const normalizedHint = normalizeOpenCodePrompt(hint.prompt);
    const matches: Array<{ candidate: SessionCandidate; deltaMs: number }> = [];

    for (const candidate of candidates) {
      if (usedSessions.has(candidate.id)) continue;
      if (!sessionAttributableToProcess(candidate, proc.startTimeMs)) continue;

      let first = firstUserCache.get(candidate.id);
      if (first === undefined) {
        first = firstUserMessage(db, candidate.id);
        firstUserCache.set(candidate.id, first);
      }
      if (!first) continue;
      if (normalizeOpenCodePrompt(first.text) !== normalizedHint) continue;
      if (first.timeMs < hint.sentAtMs - OPENCODE_SEND_HINT_SLACK_MS) continue;

      matches.push({
        candidate,
        deltaMs: Math.abs(first.timeMs - hint.sentAtMs),
      });
    }

    if (matches.length === 0) continue;

    matches.sort((a, b) => a.deltaMs - b.deltaMs || a.candidate.timeCreated - b.candidate.timeCreated);
    const bestDelta = matches[0]!.deltaMs;
    const tied = matches.filter((m) => m.deltaMs === bestDelta);
    if (tied.length !== 1) continue;

    const winner = tied[0]!.candidate;
    usedPids.add(proc.pid);
    usedSessions.add(winner.id);
    assigned.set(proc.pid, {
      id: winner.id,
      directory: winner.directory,
      timeCreated: winner.timeCreated,
    });
  }

  return assigned;
}

/**
 * Greedy 1:1 assignment of OpenCode sessions to processes in the same directory.
 * Avoids pinning a new process to an older session that finished before it started.
 */
export function assignSessionsToProcesses(
  db: Database.Database,
  processes: OpenCodeProcessSessionProbe[],
  options: AssignOpenCodeSessionsOptions = {},
): Map<number, OpenCodeSessionRow> {
  const byCwd = new Map<string, OpenCodeProcessSessionProbe[]>();
  for (const proc of processes) {
    const list = byCwd.get(proc.cwd) ?? [];
    list.push(proc);
    byCwd.set(proc.cwd, list);
  }

  const assigned = new Map<number, OpenCodeSessionRow>();
  const hints = options.sendHints ?? [];

  for (const [cwd, procs] of byCwd) {
    const candidates = listCandidatesForDirectory(db, cwd);
    const cwdHints = hints.filter((h) => h.cwd === cwd);
    const hinted = assignBySendHints(db, procs, candidates, cwdHints);
    for (const [pid, row] of hinted) assigned.set(pid, row);

    const usedPids = new Set(hinted.keys());
    const usedSessions = new Set([...hinted.values()].map((r) => r.id));

    const pairs: Array<{
      proc: OpenCodeProcessSessionProbe;
      candidate: SessionCandidate;
      deltaMs: number;
    }> = [];

    for (const proc of procs) {
      if (usedPids.has(proc.pid)) continue;
      for (const candidate of candidates) {
        if (usedSessions.has(candidate.id)) continue;
        if (!sessionAttributableToProcess(candidate, proc.startTimeMs)) continue;
        if (
          !processMayClaimSessionByStartTime(
            candidate,
            proc,
            procs,
            usedPids,
            usedSessions,
            candidates,
          )
        ) {
          continue;
        }
        pairs.push({
          proc,
          candidate,
          deltaMs: Math.abs(candidate.timeCreated - proc.startTimeMs),
        });
      }
    }

    pairs.sort((a, b) => a.deltaMs - b.deltaMs || a.candidate.timeCreated - b.candidate.timeCreated);

    for (const { proc, candidate } of pairs) {
      if (usedPids.has(proc.pid) || usedSessions.has(candidate.id)) continue;
      if (
        !processMayClaimSessionByStartTime(
          candidate,
          proc,
          procs,
          usedPids,
          usedSessions,
          candidates,
        )
      ) {
        continue;
      }
      usedPids.add(proc.pid);
      usedSessions.add(candidate.id);
      assigned.set(proc.pid, {
        id: candidate.id,
        directory: candidate.directory,
        timeCreated: candidate.timeCreated,
      });
    }
  }

  return assigned;
}

export function findSessionById(
  db: Database.Database,
  sessionId: string,
): OpenCodeSessionRow | null {
  if (sessionUsesV2Messages(db, sessionId) && hasTable(db, "session_v2")) {
    try {
      const row = db
        .prepare("SELECT id, directory, time_created FROM session_v2 WHERE id = ?")
        .get(sessionId) as { id: string; directory: string; time_created: number } | undefined;
      if (row) {
        return { id: row.id, directory: row.directory, timeCreated: row.time_created };
      }
    } catch {
      /* fall through */
    }
  }
  if (hasTable(db, "session_v2")) {
    try {
      const row = db
        .prepare("SELECT id, directory, time_created FROM session_v2 WHERE id = ?")
        .get(sessionId) as { id: string; directory: string; time_created: number } | undefined;
      if (row) {
        return { id: row.id, directory: row.directory, timeCreated: row.time_created };
      }
    } catch {
      /* fall through */
    }
  }
  if (hasTable(db, "session")) {
    try {
      const row = db
        .prepare("SELECT id, directory, time_created FROM session WHERE id = ?")
        .get(sessionId) as { id: string; directory: string; time_created: number } | undefined;
      if (row) {
        return { id: row.id, directory: row.directory, timeCreated: row.time_created };
      }
    } catch {
      return null;
    }
  }
  return null;
}

function listAllCandidates(db: Database.Database): SessionCandidate[] {
  const skipLegacy = legacySessionIdsWithV2Messages(db);
  const byId = new Map<string, SessionCandidate>();

  const merge = (candidate: SessionCandidate) => {
    const existing = byId.get(candidate.id);
    if (!existing) {
      byId.set(candidate.id, candidate);
      return;
    }
    const keep = pickBestCandidate([existing, candidate]) ?? existing;
    const merged =
      existing.source !== candidate.source
        ? candidate.source === "v2"
          ? candidate
          : existing.source === "v2"
            ? existing
            : keep
        : keep;
    byId.set(candidate.id, merged);
  };

  if (hasTable(db, "session_v2")) {
    try {
      const rows = db.prepare("SELECT id, directory, time_created FROM session_v2").all() as Array<{
        id: string;
        directory: string;
        time_created: number;
      }>;
      for (const row of rows) {
        const activity = maxMessageActivity(db, row.id, "v2") ?? row.time_created;
        merge({
          id: row.id,
          directory: row.directory,
          timeCreated: row.time_created,
          source: "v2",
          activityMs: activity,
        });
      }
    } catch {
      /* ignore */
    }
  }

  if (hasTable(db, "session")) {
    try {
      const rows = db.prepare("SELECT id, directory, time_created FROM session").all() as Array<{
        id: string;
        directory: string;
        time_created: number;
      }>;
      for (const row of rows) {
        if (skipLegacy.has(row.id)) continue;
        const activity = maxMessageActivity(db, row.id, "legacy") ?? 0;
        merge({
          id: row.id,
          directory: row.directory,
          timeCreated: row.time_created,
          source: "legacy",
          activityMs: activity,
        });
      }
    } catch {
      /* ignore */
    }
  }

  return [...byId.values()];
}

export function listAllSessions(db: Database.Database): OpenCodeSessionRow[] {
  try {
    return listAllCandidates(db)
      .sort((a, b) => b.timeCreated - a.timeCreated)
      .map((row) => ({ id: row.id, directory: row.directory, timeCreated: row.timeCreated }));
  } catch {
    return [];
  }
}
