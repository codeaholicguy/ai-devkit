//! Table detection and unified session queries for legacy and v2 OpenCode DBs.

use rusqlite::Connection;
use std::collections::{HashMap, HashSet};


#[derive(Debug, Clone)]
pub struct SessionRow {
    pub session_id: String,
    pub directory: String,
    pub time_created_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SessionSource {
    V2,
    Legacy,
}

#[derive(Debug, Clone)]
struct SessionCandidate {
    row: SessionRow,
    source: SessionSource,
    activity_ms: i64,
}

fn has_table(conn: &Connection, name: &str) -> bool {
    conn.query_row(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1",
        [name],
        |_| Ok(()),
    )
    .is_ok()
}

/// True when this session's transcript is in `session_message` (OpenCode 2.x).
pub fn session_uses_v2_messages(conn: &Connection, session_id: &str) -> bool {
    if !has_table(conn, "session_message") {
        return false;
    }
    conn.query_row(
        "SELECT 1 FROM session_message WHERE session_id = ?1 LIMIT 1",
        [session_id],
        |_| Ok(()),
    )
    .is_ok()
}

fn max_message_activity(conn: &Connection, session_id: &str, source: SessionSource) -> Option<i64> {
    if source == SessionSource::V2 && has_table(conn, "session_message") {
        if let Ok(Some(mx)) = conn.query_row(
            "SELECT MAX(time_updated) FROM session_message WHERE session_id = ?1",
            [session_id],
            |r| r.get::<_, Option<i64>>(0),
        ) {
            return Some(mx);
        }
    }
    if source == SessionSource::Legacy && has_table(conn, "message") {
        if let Ok(Some(mx)) = conn.query_row(
            "SELECT MAX(time_updated) FROM message WHERE session_id = ?1",
            [session_id],
            |r| r.get::<_, Option<i64>>(0),
        ) {
            return Some(mx);
        }
    }
    None
}

fn candidate_score(c: &SessionCandidate) -> i64 {
    if c.activity_ms > 0 {
        c.activity_ms
    } else if c.source == SessionSource::V2 {
        c.row.time_created_ms
    } else {
        0
    }
}

pub fn is_legacy_only_opencode_database(conn: &Connection) -> bool {
    if !has_table(conn, "session") {
        return false;
    }
    if has_table(conn, "session_v2") {
        if conn
            .query_row("SELECT 1 FROM session_v2 LIMIT 1", [], |_| Ok(()))
            .is_ok()
        {
            return false;
        }
    }
    if has_table(conn, "session_message") {
        if conn
            .query_row("SELECT 1 FROM session_message LIMIT 1", [], |_| Ok(()))
            .is_ok()
        {
            return false;
        }
    }
    true
}

fn find_legacy_newest_session_for_directory(
    conn: &Connection,
    directory: &str,
) -> Option<SessionRow> {
    conn.query_row(
        "SELECT id, directory, time_created FROM session WHERE directory = ?1 ORDER BY time_created DESC LIMIT 1",
        [directory],
        |r| {
            Ok(SessionRow {
                session_id: r.get(0)?,
                directory: r.get(1)?,
                time_created_ms: r.get(2)?,
            })
        },
    )
    .ok()
}

fn legacy_session_ids_with_v2_messages(conn: &Connection) -> HashSet<String> {
    let mut ids = HashSet::new();
    if !has_table(conn, "session_message") || !has_table(conn, "session") {
        return ids;
    }
    let mut stmt = match conn.prepare(
        "SELECT DISTINCT sm.session_id AS id FROM session_message sm INNER JOIN session s ON s.id = sm.session_id",
    ) {
        Ok(s) => s,
        Err(_) => return ids,
    };
    let rows = stmt.query_map([], |r| r.get::<_, String>(0));
    if let Ok(rows) = rows {
        for row in rows.flatten() {
            ids.insert(row);
        }
    }
    ids
}

fn pick_best<'a>(candidates: &[&'a SessionCandidate]) -> Option<&'a SessionCandidate> {
    candidates.iter().copied().reduce(|best, cur| {
        let best_score = candidate_score(best);
        let cur_score = candidate_score(cur);
        if cur_score > best_score {
            return cur;
        }
        if cur_score < best_score {
            return best;
        }
        if cur.row.time_created_ms > best.row.time_created_ms {
            return cur;
        }
        if cur.row.time_created_ms < best.row.time_created_ms {
            return best;
        }
        if cur.source == SessionSource::V2 {
            cur
        } else {
            best
        }
    })
}

fn best_session_candidate_for_directory(
    conn: &Connection,
    directory: &str,
    source: SessionSource,
) -> Option<SessionCandidate> {
    match source {
        SessionSource::V2 if has_table(conn, "session_v2") => {
            if !has_table(conn, "session_message") {
                return conn
                    .query_row(
                        "SELECT id, directory, time_created FROM session_v2 WHERE directory = ?1 ORDER BY time_created DESC LIMIT 1",
                        [directory],
                        |r| {
                            Ok(SessionCandidate {
                                row: SessionRow {
                                    session_id: r.get(0)?,
                                    directory: r.get(1)?,
                                    time_created_ms: r.get(2)?,
                                },
                                source: SessionSource::V2,
                                activity_ms: r.get(2)?,
                            })
                        },
                    )
                    .ok();
            }
            conn
                .query_row(
                    "WITH dir AS (SELECT id, directory, time_created FROM session_v2 WHERE directory = ?1)
                     SELECT dir.id, dir.directory, dir.time_created,
                            COALESCE(MAX(sm.time_updated), dir.time_created) AS activity_ms
                     FROM dir
                     LEFT JOIN session_message sm ON sm.session_id = dir.id
                     GROUP BY dir.id
                     ORDER BY activity_ms DESC, dir.time_created DESC
                     LIMIT 1",
                    [directory],
                    |r| {
                        Ok(SessionCandidate {
                            row: SessionRow {
                                session_id: r.get(0)?,
                                directory: r.get(1)?,
                                time_created_ms: r.get(2)?,
                            },
                            source: SessionSource::V2,
                            activity_ms: r.get(3)?,
                        })
                    },
                )
                .ok()
        }
        SessionSource::Legacy if has_table(conn, "session") => {
            let skip = legacy_session_ids_with_v2_messages(conn);
            let mut stmt = conn
                .prepare(
                    "WITH dir AS (SELECT id, directory, time_created FROM session WHERE directory = ?1)
                     SELECT dir.id, dir.directory, dir.time_created,
                            COALESCE(MAX(m.time_updated), 0) AS activity_ms
                     FROM dir
                     LEFT JOIN message m ON m.session_id = dir.id
                     GROUP BY dir.id
                     ORDER BY activity_ms DESC, dir.time_created DESC",
                )
                .ok()?;
            let rows = stmt
                .query_map([directory], |r| {
                    Ok(SessionCandidate {
                        row: SessionRow {
                            session_id: r.get(0)?,
                            directory: r.get(1)?,
                            time_created_ms: r.get(2)?,
                        },
                        source: SessionSource::Legacy,
                        activity_ms: r.get(3)?,
                    })
                })
                .ok()?;
            for row in rows.flatten() {
                if !skip.contains(&row.row.session_id) {
                    return Some(row);
                }
            }
            None
        }
        _ => None,
    }
}

pub fn find_newest_session_for_directory(conn: &Connection, directory: &str) -> Option<SessionRow> {
    if is_legacy_only_opencode_database(conn) {
        return find_legacy_newest_session_for_directory(conn, directory);
    }
    let candidates = [
        best_session_candidate_for_directory(conn, directory, SessionSource::V2),
        best_session_candidate_for_directory(conn, directory, SessionSource::Legacy),
    ]
    .into_iter()
    .flatten()
    .collect::<Vec<_>>();
    let refs: Vec<&SessionCandidate> = candidates.iter().collect();
    pick_best(&refs).map(|c| c.row.clone())
}

pub fn list_all_sessions(conn: &Connection) -> Vec<SessionRow> {
    let skip_legacy = legacy_session_ids_with_v2_messages(conn);
    let mut by_id: HashMap<String, SessionCandidate> = HashMap::new();

    let merge = |by_id: &mut HashMap<String, SessionCandidate>, candidate: SessionCandidate| {
        if let Some(existing) = by_id.get(&candidate.row.session_id) {
            let picked = pick_best(&[existing, &candidate]).unwrap_or(existing);
            let keep = if existing.source != candidate.source {
                if candidate.source == SessionSource::V2 {
                    &candidate
                } else if existing.source == SessionSource::V2 {
                    existing
                } else {
                    picked
                }
            } else {
                picked
            };
            by_id.insert(keep.row.session_id.clone(), (*keep).clone());
        } else {
            by_id.insert(candidate.row.session_id.clone(), candidate);
        }
    };

    if has_table(conn, "session_v2") {
        if let Ok(mut stmt) = conn.prepare("SELECT id, directory, time_created FROM session_v2") {
            let rows = stmt.query_map([], |r| {
                Ok(SessionRow {
                    session_id: r.get(0)?,
                    directory: r.get(1)?,
                    time_created_ms: r.get(2)?,
                })
            });
            if let Ok(rows) = rows {
                for row in rows.flatten() {
                    let activity = max_message_activity(conn, &row.session_id, SessionSource::V2)
                        .unwrap_or(row.time_created_ms);
                    merge(
                        &mut by_id,
                        SessionCandidate {
                            row,
                            source: SessionSource::V2,
                            activity_ms: activity,
                        },
                    );
                }
            }
        }
    }

    if has_table(conn, "session") {
        if let Ok(mut stmt) = conn.prepare("SELECT id, directory, time_created FROM session") {
            let rows = stmt.query_map([], |r| {
                Ok(SessionRow {
                    session_id: r.get(0)?,
                    directory: r.get(1)?,
                    time_created_ms: r.get(2)?,
                })
            });
            if let Ok(rows) = rows {
                for row in rows.flatten() {
                    if skip_legacy.contains(&row.session_id) {
                        continue;
                    }
                    let activity =
                        max_message_activity(conn, &row.session_id, SessionSource::Legacy)
                            .unwrap_or(0);
                    merge(
                        &mut by_id,
                        SessionCandidate {
                            row,
                            source: SessionSource::Legacy,
                            activity_ms: activity,
                        },
                    );
                }
            }
        }
    }

    let mut sessions: Vec<SessionRow> = by_id.into_values().map(|c| c.row).collect();
    sessions.sort_by_key(|a| std::cmp::Reverse(a.time_created_ms));
    sessions
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn v2_only_discovery() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
             INSERT INTO session_v2 VALUES ('ses_a','/x',10);",
        )
        .unwrap();
        let row = find_newest_session_for_directory(&conn, "/x").unwrap();
        assert_eq!(row.session_id, "ses_a");
    }

    #[test]
    fn resumed_v2_wins_over_stale_legacy_time_created() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session (id TEXT, directory TEXT, time_created INTEGER);
             CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
             CREATE TABLE session_message (
               id TEXT, session_id TEXT, type TEXT, seq INTEGER,
               time_created INTEGER, time_updated INTEGER, data TEXT);
             INSERT INTO session VALUES ('legacy-shell','/repo',999999);
             INSERT INTO session_v2 VALUES ('ses_old','/repo',100);
             INSERT INTO session_message VALUES ('m1','ses_old','user',1,1,5000,'{}');",
        )
        .unwrap();
        let row = find_newest_session_for_directory(&conn, "/repo").unwrap();
        assert_eq!(row.session_id, "ses_old");
    }

    #[test]
    fn newest_session_row_uses_latest_activity() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
             CREATE TABLE session_message (
               id TEXT, session_id TEXT, type TEXT, seq INTEGER,
               time_created INTEGER, time_updated INTEGER, data TEXT);
             INSERT INTO session_v2 VALUES ('ses_old','/repo',1000),('ses_new','/repo',21000);
             INSERT INTO session_message VALUES ('mu','ses_old','user',1,1000,1000,'{}');
             INSERT INTO session_message VALUES ('mi','ses_old','idle',2,5000,5000,'{\"outcome\":\"succeeded\"}');
             INSERT INTO session_message VALUES ('nu','ses_new','user',1,21100,21100,'{}');",
        )
        .unwrap();
        let row = find_newest_session_for_directory(&conn, "/repo").unwrap();
        assert_eq!(row.session_id, "ses_new");
    }

    #[test]
    fn legacy_only_uses_time_created_not_activity() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session (id TEXT, directory TEXT, time_created INTEGER);
             CREATE TABLE message (id TEXT, session_id TEXT, time_updated INTEGER);
             INSERT INTO session VALUES ('ses_old','/repo',100),('ses_new','/repo',200);
             INSERT INTO message VALUES ('m1','ses_old',99999);",
        )
        .unwrap();
        assert!(is_legacy_only_opencode_database(&conn));
        let row = find_newest_session_for_directory(&conn, "/repo").unwrap();
        assert_eq!(row.session_id, "ses_new");
    }

    #[test]
    fn list_dedupes_same_session_id() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session (id TEXT, directory TEXT, time_created INTEGER);
             CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
             INSERT INTO session VALUES ('same','/a',1);
             INSERT INTO session_v2 VALUES ('same','/a',1);",
        )
        .unwrap();
        let ids: Vec<_> = list_all_sessions(&conn)
            .into_iter()
            .map(|r| r.session_id)
            .collect();
        assert_eq!(ids, vec!["same"]);
    }

    #[test]
    fn large_directory_lookup_is_single_pass() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
             CREATE TABLE session_message (
               id TEXT, session_id TEXT, type TEXT, seq INTEGER,
               time_created INTEGER, time_updated INTEGER, data TEXT);",
        )
        .unwrap();
        let dir = "/big-repo";
        let tx = conn.unchecked_transaction().unwrap();
        for i in 0..1000 {
            tx.execute(
                "INSERT INTO session_v2 (id, directory, time_created) VALUES (?1, ?2, ?3)",
                rusqlite::params![format!("ses_{i}"), dir, i],
            )
            .unwrap();
        }
        for m in 0..100_000 {
            let sid = format!("ses_{}", m % 1000);
            tx.execute(
                "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data)
                 VALUES (?1, ?2, 'user', 1, ?3, ?3, '{}')",
                rusqlite::params![format!("m_{m}"), sid, m],
            )
            .unwrap();
        }
        tx.commit().unwrap();
        let start = std::time::Instant::now();
        let row = find_newest_session_for_directory(&conn, dir).unwrap();
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        assert_eq!(row.session_id, "ses_999");
        assert!(ms < 2500.0, "lookup took {ms:.1}ms");
        eprintln!("rust_lookup_ms v2_mixed={ms:.1} winner={}", row.session_id);
    }
}

