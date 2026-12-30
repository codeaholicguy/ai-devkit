import type Database from "better-sqlite3";

export interface OpenCodeSessionRow {
  id: string;
  directory: string;
  timeCreated: number;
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

function sessionTableUnion(
  db: Database.Database,
  selectBody: string,
  orderBy: string,
): string | null {
  const parts: string[] = [];
  if (hasTable(db, "session_v2")) {
    parts.push(
      `SELECT id, directory, time_created, 2 AS source_rank FROM session_v2 ${selectBody}`,
    );
  }
  if (hasTable(db, "session")) {
    parts.push(`SELECT id, directory, time_created, 1 AS source_rank FROM session ${selectBody}`);
  }
  if (parts.length === 0) return null;
  return `${parts.join(" UNION ALL ")} ${orderBy}`;
}

export function findNewestSessionForDirectory(
  db: Database.Database,
  directory: string,
): OpenCodeSessionRow | null {
  const sql = sessionTableUnion(
    db,
    "WHERE directory = ?",
    "ORDER BY time_created DESC, source_rank DESC LIMIT 1",
  );
  if (!sql) return null;

  const placeholders = sql.match(/\?/g)?.length ?? 0;
  const params = Array.from({ length: placeholders }, () => directory);
  try {
    const row = db.prepare(sql).get(...params) as
      | { id: string; directory: string; time_created: number }
      | undefined;
    if (!row) return null;
    return { id: row.id, directory: row.directory, timeCreated: row.time_created };
  } catch {
    return null;
  }
}

export function findSessionById(
  db: Database.Database,
  sessionId: string,
): OpenCodeSessionRow | null {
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

export function listAllSessions(db: Database.Database): OpenCodeSessionRow[] {
  const sql = sessionTableUnion(db, "", "ORDER BY time_created DESC");
  if (!sql) return [];
  try {
    const rows = db.prepare(sql).all() as Array<{
      id: string;
      directory: string;
      time_created: number;
    }>;
    return rows.map((row) => ({
      id: row.id,
      directory: row.directory,
      timeCreated: row.time_created,
    }));
  } catch {
    return [];
  }
}
