//! Table detection and unified session queries for legacy and v2 OpenCode DBs.

use rusqlite::Connection;
use std::collections::{HashMap, HashSet};

use super::hints::{normalize_opencode_prompt, OpenCodeSendHint, SEND_HINT_SLACK_MS};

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

#[derive(Clone)]
struct FirstUserMessage {
    text: String,
    time_ms: i64,
}

fn first_user_message(conn: &Connection, session_id: &str) -> Option<FirstUserMessage> {
    if session_uses_v2_messages(conn, session_id) && has_table(conn, "session_message") {
        if let Ok(row) = conn.query_row(
            "SELECT json_extract(data, '$.text') AS text, time_created AS timeMs
             FROM session_message
             WHERE session_id = ?1 AND type = 'user'
             ORDER BY seq ASC
             LIMIT 1",
            [session_id],
            |r| {
                let text: Option<String> = r.get(0)?;
                let time_ms: i64 = r.get(1)?;
                Ok((text, time_ms))
            },
        ) {
            if let (Some(text), time_ms) = row {
                if !text.is_empty() {
                    return Some(FirstUserMessage { text, time_ms });
                }
            }
        }
    }
    if has_table(conn, "part") && has_table(conn, "message") {
        if let Ok(row) = conn.query_row(
            "SELECT json_extract(p.data, '$.text') AS text, p.time_created AS timeMs
             FROM part p
             JOIN message m ON p.message_id = m.id
             WHERE p.session_id = ?1
               AND json_extract(m.data, '$.role') = 'user'
               AND json_extract(p.data, '$.type') = 'text'
               AND json_extract(p.data, '$.text') IS NOT NULL
             ORDER BY p.time_created ASC
             LIMIT 1",
            [session_id],
            |r| {
                let text: Option<String> = r.get(0)?;
                let time_ms: i64 = r.get(1)?;
                Ok((text, time_ms))
            },
        ) {
            if let (Some(text), time_ms) = row {
                if !text.is_empty() {
                    return Some(FirstUserMessage { text, time_ms });
                }
            }
        }
    }
    None
}

fn session_created_after_process_start(c: &SessionCandidate, process_start_ms: i64) -> bool {
    c.row.time_created_ms >= process_start_ms
}

fn processes_with_session_created_after_start(
    c: &SessionCandidate,
    procs: &[(i64, i64)],
    used_pids: &HashSet<i64>,
) -> Vec<(i64, i64)> {
    procs
        .iter()
        .copied()
        .filter(|(pid, start_ms)| {
            !used_pids.contains(pid)
                && session_attributable_to_process(c, *start_ms)
                && session_created_after_process_start(c, *start_ms)
        })
        .collect()
}

fn unassigned_sessions_with_attributable_process(
    candidates: &[SessionCandidate],
    procs: &[(i64, i64)],
    used_pids: &HashSet<i64>,
    used_sessions: &HashSet<String>,
) -> usize {
    candidates
        .iter()
        .filter(|c| {
            !used_sessions.contains(&c.row.session_id)
                && procs.iter().any(|(pid, start_ms)| {
                    !used_pids.contains(pid) && session_attributable_to_process(c, *start_ms)
                })
        })
        .count()
}

fn is_unique_closest_process_for_session(
    c: &SessionCandidate,
    start_ms: i64,
    competitors: &[(i64, i64)],
) -> bool {
    let target_delta = (c.row.time_created_ms - start_ms).abs();
    let mut competitor_deltas: Vec<i64> = competitors
        .iter()
        .map(|(_, s)| (c.row.time_created_ms - s).abs())
        .collect();
    let min_delta = *competitor_deltas.iter().min().unwrap_or(&target_delta);
    if target_delta != min_delta {
        return false;
    }
    competitor_deltas.retain(|d| *d == min_delta);
    competitor_deltas.len() == 1
}

fn process_may_claim_session_by_start_time(
    c: &SessionCandidate,
    pid: i64,
    start_ms: i64,
    procs: &[(i64, i64)],
    used_pids: &HashSet<i64>,
    used_sessions: &HashSet<String>,
    candidates: &[SessionCandidate],
) -> bool {
    let competitors = processes_with_session_created_after_start(c, procs, used_pids);
    if competitors.len() <= 1 {
        return true;
    }
    if unassigned_sessions_with_attributable_process(candidates, procs, used_pids, used_sessions) < 2 {
        return false;
    }
    is_unique_closest_process_for_session(c, start_ms, &competitors)
        && competitors.iter().any(|(p, _)| *p == pid)
}

fn assign_by_send_hints(
    conn: &Connection,
    procs: &[(i64, i64)],
    candidates: &[SessionCandidate],
    hints: &[OpenCodeSendHint],
) -> HashMap<i64, SessionRow> {
    let mut assigned = HashMap::new();
    let mut used_pids = HashSet::new();
    let mut used_sessions = HashSet::new();
    let mut first_user_cache: HashMap<String, Option<FirstUserMessage>> = HashMap::new();

    let mut sorted_hints: Vec<&OpenCodeSendHint> = hints.iter().collect();
    sorted_hints.sort_by(|a, b| {
        a.sent_at_ms
            .cmp(&b.sent_at_ms)
            .then(a.pid.cmp(&b.pid))
    });

    for hint in sorted_hints {
        if used_pids.contains(&hint.pid) {
            continue;
        }
        let Some((_, start_ms)) = procs.iter().find(|(pid, _)| *pid == hint.pid) else {
            continue;
        };

        let normalized_hint = normalize_opencode_prompt(&hint.prompt);
        let mut matches: Vec<(&SessionCandidate, i64)> = Vec::new();

        for c in candidates {
            if used_sessions.contains(&c.row.session_id) {
                continue;
            }
            if !session_attributable_to_process(c, *start_ms) {
                continue;
            }
            let first = match first_user_cache.get(&c.row.session_id) {
                Some(v) => v.clone(),
                None => {
                    let v = first_user_message(conn, &c.row.session_id);
                    first_user_cache.insert(c.row.session_id.clone(), v.clone());
                    v
                }
            };
            let Some(first) = first else {
                continue;
            };
            if normalize_opencode_prompt(&first.text) != normalized_hint {
                continue;
            }
            if first.time_ms < hint.sent_at_ms - SEND_HINT_SLACK_MS {
                continue;
            }
            matches.push((c, (first.time_ms - hint.sent_at_ms).abs()));
        }

        if matches.is_empty() {
            continue;
        }
        matches.sort_by(|a, b| {
            a.1.cmp(&b.1)
                .then(a.0.row.time_created_ms.cmp(&b.0.row.time_created_ms))
        });
        let best_delta = matches[0].1;
        let tied: Vec<_> = matches.iter().filter(|(_, d)| *d == best_delta).collect();
        if tied.len() != 1 {
            continue;
        }

        let winner = tied[0].0;
        used_pids.insert(hint.pid);
        used_sessions.insert(winner.row.session_id.clone());
        assigned.insert(hint.pid, winner.row.clone());
    }

    assigned
}

/// Greedy 1:1 pairing of processes to sessions in the same directory.
pub fn assign_sessions_to_processes(
    conn: &Connection,
    processes: &[(i64, String, i64)],
    send_hints: &[OpenCodeSendHint],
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
        let cwd_hints: Vec<OpenCodeSendHint> = send_hints
            .iter()
            .filter(|h| h.cwd == cwd)
            .cloned()
            .collect();
        let hinted = assign_by_send_hints(conn, &procs, &candidates, &cwd_hints);
        for (pid, row) in &hinted {
            out.insert(*pid, row.clone());
        }

        let mut used_pids: HashSet<i64> = hinted.keys().copied().collect();
        let mut used_sessions: HashSet<String> = hinted
            .values()
            .map(|r| r.session_id.clone())
            .collect();

        let mut pairs: Vec<Pair<'_>> = Vec::new();
        for (pid, start_ms) in &procs {
            if used_pids.contains(pid) {
                continue;
            }
            for c in &candidates {
                if used_sessions.contains(&c.row.session_id) {
                    continue;
                }
                if !session_attributable_to_process(c, *start_ms) {
                    continue;
                }
                if !process_may_claim_session_by_start_time(
                    c,
                    *pid,
                    *start_ms,
                    &procs,
                    &used_pids,
                    &used_sessions,
                    &candidates,
                ) {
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

        for pair in pairs {
            if used_pids.contains(&pair.pid) || used_sessions.contains(&pair.candidate.row.session_id) {
                continue;
            }
            let (_, start_ms) = procs
                .iter()
                .find(|(p, _)| *p == pair.pid)
                .copied()
                .unwrap_or((pair.pid, 0));
            if !process_may_claim_session_by_start_time(
                pair.candidate,
                pair.pid,
                start_ms,
                &procs,
                &used_pids,
                &used_sessions,
                &candidates,
            ) {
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
        let assigned = assign_sessions_to_processes(&conn, &[(100, "/repo".into(), 20_000)], &[]);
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
            &[],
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
            &[],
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
        let assigned = assign_sessions_to_processes(&conn, &[(77, "/repo".into(), 50_000)], &[]);
        assert_eq!(
            assigned.get(&77).map(|r| r.session_id.as_str()),
            Some("ses_resume")
        );
    }

    #[test]
    fn late_session_not_stolen_by_idle_neighbor() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
             CREATE TABLE session_message (
               id TEXT, session_id TEXT, type TEXT, seq INTEGER,
               time_created INTEGER, time_updated INTEGER, data TEXT);
             INSERT INTO session_v2 VALUES ('ses_late','/repo',60000);
             INSERT INTO session_message VALUES ('u','ses_late','user',1,60000,60000,'{\"text\":\"Reply with exactly PONG\"}');",
        )
        .unwrap();
        let assigned = assign_sessions_to_processes(
            &conn,
            &[(1, "/repo".into(), 10_000), (2, "/repo".into(), 12_000)],
            &[],
        );
        assert!(!assigned.contains_key(&1));
        assert!(!assigned.contains_key(&2));
    }

    #[test]
    fn late_session_bound_by_send_hint() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
             CREATE TABLE session_message (
               id TEXT, session_id TEXT, type TEXT, seq INTEGER,
               time_created INTEGER, time_updated INTEGER, data TEXT);
             INSERT INTO session_v2 VALUES ('ses_late','/repo',60000);
             INSERT INTO session_message VALUES ('u','ses_late','user',1,60000,60000,'{\"text\":\"Reply with exactly PONG\"}');",
        )
        .unwrap();
        let hints = vec![OpenCodeSendHint {
            pid: 1,
            cwd: "/repo".into(),
            prompt: "Reply with exactly PONG".into(),
            sent_at_ms: 59_500,
        }];
        let assigned = assign_sessions_to_processes(
            &conn,
            &[(1, "/repo".into(), 10_000), (2, "/repo".into(), 12_000)],
            &hints,
        );
        assert_eq!(
            assigned.get(&1).map(|r| r.session_id.as_str()),
            Some("ses_late")
        );
        assert!(!assigned.contains_key(&2));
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
