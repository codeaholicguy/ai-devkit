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

fn list_candidates_for_directory(conn: &Connection, directory: &str) -> Vec<SessionCandidate> {
    let skip_legacy = legacy_session_ids_with_v2_messages(conn);
    let mut out = Vec::new();

    if has_table(conn, "session_v2") {
        if let Ok(mut stmt) =
            conn.prepare("SELECT id, directory, time_created FROM session_v2 WHERE directory = ?1")
        {
            let rows = stmt.query_map([directory], |r| {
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
                    out.push(SessionCandidate {
                        row,
                        source: SessionSource::V2,
                        activity_ms: activity,
                    });
                }
            }
        }
    }

    if has_table(conn, "session") {
        if let Ok(mut stmt) =
            conn.prepare("SELECT id, directory, time_created FROM session WHERE directory = ?1")
        {
            let rows = stmt.query_map([directory], |r| {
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
                    out.push(SessionCandidate {
                        row,
                        source: SessionSource::Legacy,
                        activity_ms: activity,
                    });
                }
            }
        }
    }

    out
}

pub fn find_newest_session_for_directory(conn: &Connection, directory: &str) -> Option<SessionRow> {
    let candidates = list_candidates_for_directory(conn, directory);
    let refs: Vec<&SessionCandidate> = candidates.iter().collect();
    pick_best(&refs).map(|c| c.row.clone())
}

fn session_attributable_to_process(c: &SessionCandidate, process_start_ms: i64) -> bool {
    if c.row.time_created_ms >= process_start_ms {
        return true;
    }
    c.activity_ms >= process_start_ms
}

/// Greedy 1:1 pairing of processes to sessions in the same directory.
pub fn assign_sessions_to_processes(
    conn: &Connection,
    processes: &[(i64, String, i64)],
) -> std::collections::HashMap<i64, SessionRow> {
    use std::collections::{HashMap, HashSet};
    let mut by_cwd: HashMap<String, Vec<(i64, i64)>> = HashMap::new();
    for (pid, cwd, start_ms) in processes {
        by_cwd.entry(cwd.clone()).or_default().push((*pid, *start_ms));
    }

    struct Pair<'a> {
        pid: i64,
        candidate: &'a SessionCandidate,
        delta_ms: i64,
    }

    let mut out = HashMap::new();
    for (cwd, procs) in by_cwd {
        let candidates = list_candidates_for_directory(conn, &cwd);
        let mut pairs: Vec<Pair<'_>> = Vec::new();
        for (pid, start_ms) in &procs {
            for c in &candidates {
                if !session_attributable_to_process(c, *start_ms) {
                    continue;
                }
                pairs.push(Pair {
                    pid: *pid,
                    candidate: c,
                    delta_ms: (c.row.time_created_ms - start_ms).abs(),
                });
            }
        }
        pairs.sort_by(|a, b| {
            a.delta_ms
                .cmp(&b.delta_ms)
                .then(a.candidate.row.time_created_ms.cmp(&b.candidate.row.time_created_ms))
        });

        let mut used_pids = HashSet::new();
        let mut used_sessions = HashSet::new();
        for pair in pairs {
            if used_pids.contains(&pair.pid) || used_sessions.contains(&pair.candidate.row.session_id) {
                continue;
            }
            used_pids.insert(pair.pid);
            used_sessions.insert(pair.candidate.row.session_id.clone());
            out.insert(pair.pid, pair.candidate.row.clone());
        }
    }
    out
}

#[allow(dead_code)] // parity with TS OpenCodeSessionLocator.findSessionsById
pub fn find_session_by_id(conn: &Connection, session_id: &str) -> Option<SessionRow> {
    if session_uses_v2_messages(conn, session_id) && has_table(conn, "session_v2") {
        if let Ok(row) = conn.query_row(
            "SELECT id, directory, time_created FROM session_v2 WHERE id = ?1",
            [session_id],
            |r| {
                Ok(SessionRow {
                    session_id: r.get(0)?,
                    directory: r.get(1)?,
                    time_created_ms: r.get(2)?,
                })
            },
        ) {
            return Some(row);
        }
    }
    if has_table(conn, "session_v2") {
        if let Ok(row) = conn.query_row(
            "SELECT id, directory, time_created FROM session_v2 WHERE id = ?1",
            [session_id],
            |r| {
                Ok(SessionRow {
                    session_id: r.get(0)?,
                    directory: r.get(1)?,
                    time_created_ms: r.get(2)?,
                })
            },
        ) {
            return Some(row);
        }
    }
    if has_table(conn, "session") {
        return conn
            .query_row(
                "SELECT id, directory, time_created FROM session WHERE id = ?1",
                [session_id],
                |r| {
                    Ok(SessionRow {
                        session_id: r.get(0)?,
                        directory: r.get(1)?,
                        time_created_ms: r.get(2)?,
                    })
                },
            )
            .ok();
    }
    None
}

#[allow(dead_code)] // parity with TS listAllSessions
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
    fn new_process_not_pinned_to_older_finished_session() {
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
        let assigned = assign_sessions_to_processes(&conn, &[(100, "/repo".into(), 20_000)]);
        assert_eq!(assigned.get(&100).map(|r| r.session_id.as_str()), Some("ses_new"));
    }

    #[test]
    fn b_unassigned_while_a_holds_only_active_session() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
             CREATE TABLE session_message (
               id TEXT, session_id TEXT, type TEXT, seq INTEGER,
               time_created INTEGER, time_updated INTEGER, data TEXT);
             INSERT INTO session_v2 VALUES ('ses_a','/repo',10000);
             INSERT INTO session_message VALUES ('u1','ses_a','user',1,10500,10500,'{}');
             INSERT INTO session_message VALUES ('i1','ses_a','idle',2,25000,25000,'{\"outcome\":\"succeeded\"}');",
        )
        .unwrap();
        let assigned = assign_sessions_to_processes(
            &conn,
            &[(1, "/repo".into(), 11_000), (2, "/repo".into(), 20_000)],
        );
        assert_eq!(assigned.get(&1).map(|r| r.session_id.as_str()), Some("ses_a"));
        assert!(!assigned.contains_key(&2));
    }

    #[test]
    fn resumed_session_stays_with_a_when_b_has_no_session() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
             CREATE TABLE session_message (
               id TEXT, session_id TEXT, type TEXT, seq INTEGER,
               time_created INTEGER, time_updated INTEGER, data TEXT);
             INSERT INTO session_v2 VALUES ('ses_resume','/repo',1000);
             INSERT INTO session_message VALUES ('ru','ses_resume','user',1,12000,12000,'{\"text\":\"go\"}');",
        )
        .unwrap();
        let assigned = assign_sessions_to_processes(
            &conn,
            &[(10, "/repo".into(), 11_000), (20, "/repo".into(), 30_000)],
        );
        assert_eq!(
            assigned.get(&10).map(|r| r.session_id.as_str()),
            Some("ses_resume")
        );
        assert!(!assigned.contains_key(&20));
    }

    #[test]
    fn resumed_session_matches_after_process_start_activity() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
             CREATE TABLE session_message (
               id TEXT, session_id TEXT, type TEXT, seq INTEGER,
               time_created INTEGER, time_updated INTEGER, data TEXT);
             INSERT INTO session_v2 VALUES ('ses_resume','/repo',1000);
             INSERT INTO session_message VALUES ('ru','ses_resume','user',1,55000,55000,'{\"text\":\"go\"}');",
        )
        .unwrap();
        let assigned = assign_sessions_to_processes(&conn, &[(77, "/repo".into(), 50_000)]);
        assert_eq!(
            assigned.get(&77).map(|r| r.session_id.as_str()),
            Some("ses_resume")
        );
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
}
