//! Table detection and unified session queries for legacy and v2 OpenCode DBs.

use rusqlite::Connection;

#[derive(Debug, Clone)]
pub struct SessionRow {
    pub session_id: String,
    pub directory: String,
    pub time_created_ms: i64,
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

pub fn find_newest_session_for_directory(conn: &Connection, directory: &str) -> Option<SessionRow> {
    let mut sql = String::new();
    let mut first = true;
    if has_table(conn, "session_v2") {
        sql.push_str(
            "SELECT id, directory, time_created, 2 AS source_rank FROM session_v2 WHERE directory = ?1",
        );
        first = false;
    }
    if has_table(conn, "session") {
        if !first {
            sql.push_str(" UNION ALL ");
        }
        sql.push_str(
            "SELECT id, directory, time_created, 1 AS source_rank FROM session WHERE directory = ?1",
        );
    }
    if sql.is_empty() {
        return None;
    }
    sql.push_str(" ORDER BY time_created DESC, source_rank DESC LIMIT 1");
    conn.query_row(&sql, [directory], |r| {
        Ok(SessionRow {
            session_id: r.get(0)?,
            directory: r.get(1)?,
            time_created_ms: r.get(2)?,
        })
    })
    .ok()
}

#[allow(dead_code)] // parity with TS OpenCodeSessionLocator.findSessionsById
pub fn find_session_by_id(conn: &Connection, session_id: &str) -> Option<SessionRow> {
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
}
