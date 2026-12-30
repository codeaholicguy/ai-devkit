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

/** No v2 session rows and no rows in `session_message` (legacy storage only). */
export function isLegacyOnlyOpenCodeDatabase(db: Database.Database): boolean {
  if (!hasTable(db, "session")) {
    return false;
  }
  if (hasTable(db, "session_v2")) {
    const v2Row = db.prepare("SELECT 1 AS ok FROM session_v2 LIMIT 1").get() as
      | { ok: number }
      | undefined;
    if (v2Row?.ok === 1) return false;
  }
  if (hasTable(db, "session_message")) {
    const msgRow = db.prepare("SELECT 1 AS ok FROM session_message LIMIT 1").get() as
      | { ok: number }
      | undefined;
    if (msgRow?.ok === 1) return false;
  }
  return true;
}

function findLegacyNewestSessionForDirectory(
  db: Database.Database,
  directory: string,
): OpenCodeSessionRow | null {
  try {
    const row = db
      .prepare(
        `SELECT id, directory, time_created FROM session
         WHERE directory = ?
         ORDER BY time_created DESC
         LIMIT 1`,
      )
      .get(directory) as { id: string; directory: string; time_created: number } | undefined;
    if (!row) return null;
    return { id: row.id, directory: row.directory, timeCreated: row.time_created };
  } catch {
    return null;
  }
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
        .prepare(
          `SELECT s.id, s.directory, s.time_created,
                  COALESCE(
                    (SELECT MAX(m.time_updated) FROM session_message m WHERE m.session_id = s.id),
                    s.time_created
                  ) AS activity_ms
           FROM session_v2 s
           WHERE s.directory = ?`,
        )
        .all(directory) as Array<{
        id: string;
        directory: string;
        time_created: number;
        activity_ms: number;
      }>;
      for (const row of rows) {
        out.push({
          id: row.id,
          directory: row.directory,
          timeCreated: row.time_created,
          source: "v2",
          activityMs: row.activity_ms,
        });
      }
    } catch {
      /* ignore */
    }
  }

  if (hasTable(db, "session")) {
    try {
      const rows = db
        .prepare(
          `SELECT s.id, s.directory, s.time_created,
                  COALESCE(
                    (SELECT MAX(m.time_updated) FROM message m WHERE m.session_id = s.id),
                    0
                  ) AS activity_ms
           FROM session s
           WHERE s.directory = ?`,
        )
        .all(directory) as Array<{
        id: string;
        directory: string;
        time_created: number;
        activity_ms: number;
      }>;
      for (const row of rows) {
        if (skipLegacy.has(row.id)) continue;
        out.push({
          id: row.id,
          directory: row.directory,
          timeCreated: row.time_created,
          source: "legacy",
          activityMs: row.activity_ms,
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

function bestSessionCandidateForDirectory(
  db: Database.Database,
  directory: string,
  source: SessionSource,
): SessionCandidate | null {
  if (source === "v2" && hasTable(db, "session_v2")) {
    try {
      if (!hasTable(db, "session_message")) {
        const row = db
          .prepare(
            `SELECT id, directory, time_created FROM session_v2 WHERE directory = ?
             ORDER BY time_created DESC LIMIT 1`,
          )
          .get(directory) as
          | { id: string; directory: string; time_created: number }
          | undefined;
        if (!row) return null;
        return {
          id: row.id,
          directory: row.directory,
          timeCreated: row.time_created,
          source: "v2",
          activityMs: row.time_created,
        };
      }
      const row = db
        .prepare(
          `WITH dir AS (
             SELECT id, directory, time_created FROM session_v2 WHERE directory = ?
           )
           SELECT dir.id, dir.directory, dir.time_created,
                  COALESCE(MAX(sm.time_updated), dir.time_created) AS activity_ms
           FROM dir
           LEFT JOIN session_message sm ON sm.session_id = dir.id
           GROUP BY dir.id
           ORDER BY activity_ms DESC, dir.time_created DESC
           LIMIT 1`,
        )
        .get(directory) as
        | { id: string; directory: string; time_created: number; activity_ms: number }
        | undefined;
      if (!row) return null;
      return {
        id: row.id,
        directory: row.directory,
        timeCreated: row.time_created,
        source: "v2",
        activityMs: row.activity_ms,
      };
    } catch {
      return null;
    }
  }
  if (source === "legacy" && hasTable(db, "session")) {
    const skipLegacy = legacySessionIdsWithV2Messages(db);
    try {
      const rows = db
        .prepare(
          `WITH dir AS (
             SELECT id, directory, time_created FROM session WHERE directory = ?
           )
           SELECT dir.id, dir.directory, dir.time_created,
                  COALESCE(MAX(m.time_updated), 0) AS activity_ms
           FROM dir
           LEFT JOIN message m ON m.session_id = dir.id
           GROUP BY dir.id
           ORDER BY activity_ms DESC, dir.time_created DESC
           LIMIT 1`,
        )
        .all(directory) as Array<{
        id: string;
        directory: string;
        time_created: number;
        activity_ms: number;
      }>;
      const row = rows.find((r) => !skipLegacy.has(r.id));
      if (!row) return null;
      return {
        id: row.id,
        directory: row.directory,
        timeCreated: row.time_created,
        source: "legacy",
        activityMs: row.activity_ms,
      };
    } catch {
      return null;
    }
  }
  return null;
}

export function findNewestSessionForDirectory(
  db: Database.Database,
  directory: string,
): OpenCodeSessionRow | null {
  if (isLegacyOnlyOpenCodeDatabase(db)) {
    return findLegacyNewestSessionForDirectory(db, directory);
  }
  const candidates = [
    bestSessionCandidateForDirectory(db, directory, "v2"),
    bestSessionCandidateForDirectory(db, directory, "legacy"),
  ].filter((row): row is SessionCandidate => row != null);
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
