import type Database from "better-sqlite3";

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

/**
 * Greedy 1:1 assignment of OpenCode sessions to processes in the same directory.
 * Avoids pinning a new process to an older session that finished before it started.
 */
export function assignSessionsToProcesses(
  db: Database.Database,
  processes: OpenCodeProcessSessionProbe[],
): Map<number, OpenCodeSessionRow> {
  const byCwd = new Map<string, OpenCodeProcessSessionProbe[]>();
  for (const proc of processes) {
    const list = byCwd.get(proc.cwd) ?? [];
    list.push(proc);
    byCwd.set(proc.cwd, list);
  }

  const assigned = new Map<number, OpenCodeSessionRow>();
  for (const [cwd, procs] of byCwd) {
    const candidates = listCandidatesForDirectory(db, cwd);
    const pairs: Array<{
      proc: OpenCodeProcessSessionProbe;
      candidate: SessionCandidate;
      deltaMs: number;
    }> = [];

    for (const proc of procs) {
      for (const candidate of candidates) {
        if (!sessionAttributableToProcess(candidate, proc.startTimeMs)) continue;
        pairs.push({
          proc,
          candidate,
          deltaMs: Math.abs(candidate.timeCreated - proc.startTimeMs),
        });
      }
    }

    pairs.sort((a, b) => a.deltaMs - b.deltaMs || a.candidate.timeCreated - b.candidate.timeCreated);

    const usedPids = new Set<number>();
    const usedSessions = new Set<string>();
    for (const { proc, candidate } of pairs) {
      if (usedPids.has(proc.pid) || usedSessions.has(candidate.id)) continue;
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

export function findSessionForProcess(
  db: Database.Database,
  directory: string,
  processStartMs: number | undefined,
  reservedSessionIds?: ReadonlySet<string>,
): OpenCodeSessionRow | null {
  if (processStartMs === undefined) {
    return null;
  }

  const candidates = listCandidatesForDirectory(db, directory).filter(
    (c) => sessionAttributableToProcess(c, processStartMs) && !reservedSessionIds?.has(c.id),
  );
  const best = pickBestCandidate(candidates);
  if (!best) return null;
  return { id: best.id, directory: best.directory, timeCreated: best.timeCreated };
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
