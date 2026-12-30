//! OpenCodeSessionParser port — `getSessionStats` queries over
//! legacy message/part rows or OpenCode 2.x `session_message`.

use rusqlite::types::Value;
use rusqlite::Connection;
use serde_json::Value as Json;

use super::schema;

/// `OpenCodeSessionStats` — last role, heartbeat, completion flag, first
/// user text (the summary). TS also reads `lastAssistantErrored`, but it
/// is never consumed by `determineStatus`, so it is dropped here.
#[derive(Default)]
pub struct SessionStats {
    pub last_role: Option<String>,
    pub last_time_updated_ms: i64,
    pub last_assistant_completed: bool,
    pub last_assistant_errored: bool,
    pub summary: String,
}

/// A first user-text row: absent, a string, or a non-string value (whose
/// `.trim()` would throw in JS → the catch resets all stats).
enum FirstText {
    Absent,
    Text(String),
    NonString,
}

/// `getSessionStats` — message.last by time_created; heartbeat
/// MAX(time_updated); last assistant completion/error flags; first user
/// text part. The TS body is a single try/catch: any query error — or a
/// non-string first text (`.trim` throws) — yields EMPTY_STATS.
pub fn get_session_stats(db: &Connection, session_id: &str) -> SessionStats {
    if schema::session_uses_v2_messages(db, session_id) {
        stats_v2_inner(db, session_id).unwrap_or_default()
    } else {
        stats_legacy_inner(db, session_id).unwrap_or_default()
    }
}

fn stats_legacy_inner(db: &Connection, session_id: &str) -> Option<SessionStats> {
    let last = db
        .query_row(
            "SELECT json_extract(data, '$.role') AS role, time_updated
             FROM message WHERE session_id = ?1
             ORDER BY time_created DESC LIMIT 1",
            [session_id],
            |r| {
                Ok((
                    r.get::<_, Option<String>>(0)?,
                    r.get::<_, i64>(1).unwrap_or(0),
                ))
            },
        )
        .ok();

    let heartbeat: Option<i64> = db
        .query_row(
            "SELECT MAX(time_updated) FROM message WHERE session_id = ?1",
            [session_id],
            |r| r.get::<_, Option<i64>>(0),
        )
        .ok()?;

    let last_assistant = db
        .query_row(
            "SELECT json_extract(data, '$.time.completed'),
                    json_extract(data, '$.time.error')
             FROM message WHERE session_id = ?1
               AND json_extract(data, '$.role') = 'assistant'
             ORDER BY time_created DESC LIMIT 1",
            [session_id],
            |r| {
                let present = |i: usize| {
                    !matches!(r.get_ref(i), Ok(rusqlite::types::ValueRef::Null) | Err(_))
                };
                Ok((present(0), present(1)))
            },
        )
        .ok();

    let first_text = db
        .query_row(
            "SELECT json_extract(p.data, '$.text') AS text
             FROM part p JOIN message m ON p.message_id = m.id
             WHERE p.session_id = ?1
               AND json_extract(m.data, '$.role') = 'user'
               AND json_extract(p.data, '$.type') = 'text'
               AND json_extract(p.data, '$.text') IS NOT NULL
             ORDER BY p.time_created ASC LIMIT 1",
            [session_id],
            |r| {
                Ok(match r.get::<_, Value>(0)? {
                    Value::Text(t) => FirstText::Text(t.trim().to_string()),
                    _ => FirstText::NonString,
                })
            },
        )
        .ok()
        .unwrap_or(FirstText::Absent);
    if matches!(first_text, FirstText::NonString) {
        return None;
    }

    let (last_role, last_time_updated) = last
        .map(|(role, t)| (role, Some(t)))
        .unwrap_or((None, None));

    Some(SessionStats {
        last_role,
        last_time_updated_ms: heartbeat.or(last_time_updated).unwrap_or(0),
        last_assistant_completed: last_assistant.map(|(c, _)| c).unwrap_or(false),
        last_assistant_errored: last_assistant.map(|(_, e)| e).unwrap_or(false),
        summary: match first_text {
            FirstText::Text(t) => t,
            _ => String::new(),
        },
    })
}

fn stats_v2_inner(db: &Connection, session_id: &str) -> Option<SessionStats> {
    let (last_type, last_updated, last_data): (Option<String>, i64, Option<String>) = db
        .query_row(
            "SELECT type, time_updated, data
             FROM session_message WHERE session_id = ?1
             ORDER BY seq DESC LIMIT 1",
            [session_id],
            |r| Ok((r.get(0)?, r.get::<_, i64>(1).unwrap_or(0), r.get(2)?)),
        )
        .ok()?;

    let heartbeat: Option<i64> = db
        .query_row(
            "SELECT MAX(time_updated) FROM session_message WHERE session_id = ?1",
            [session_id],
            |r| r.get::<_, Option<i64>>(0),
        )
        .ok()?;

    let last_assistant: Option<(String, String)> = db
        .query_row(
            "SELECT id, data FROM session_message
             WHERE session_id = ?1 AND type = 'assistant'
             ORDER BY seq DESC LIMIT 1",
            [session_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .ok();
    let last_assistant_data = last_assistant.as_ref().map(|(_, d)| d.as_str());

    let first_text = db
        .query_row(
            "SELECT json_extract(data, '$.text')
             FROM session_message
             WHERE session_id = ?1 AND type = 'user'
             ORDER BY seq ASC LIMIT 1",
            [session_id],
            |r| {
                Ok(match r.get::<_, Value>(0)? {
                    Value::Text(t) => FirstText::Text(t.trim().to_string()),
                    Value::Null => FirstText::Absent,
                    _ => FirstText::NonString,
                })
            },
        )
        .ok()
        .unwrap_or(FirstText::Absent);
    if matches!(first_text, FirstText::NonString) {
        return None;
    }

    let last_json: Json = last_data
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(Json::Null);
    let assistant_json: Json = last_assistant_data
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(Json::Null);

    let (last_role, mut last_assistant_completed, last_assistant_errored) =
        v2_status_from_last(last_type.as_deref(), &last_json, &assistant_json);

    if last_type.as_deref() == Some("idle") && last_assistant_completed {
        if let Some((assistant_id, assistant_data)) = last_assistant.as_ref() {
            if !assistant_message_has_text(db, session_id, assistant_id, assistant_data) {
                last_assistant_completed = false;
            }
        } else {
            last_assistant_completed = false;
        }
    }

    Some(SessionStats {
        last_role,
        last_time_updated_ms: heartbeat.unwrap_or(last_updated),
        last_assistant_completed,
        last_assistant_errored,
        summary: match first_text {
            FirstText::Text(t) => t,
            _ => String::new(),
        },
    })
}

fn assistant_message_has_text(
    db: &Connection,
    session_id: &str,
    message_id: &str,
    data_json: &str,
) -> bool {
    let payload: Json = serde_json::from_str(data_json).unwrap_or(Json::Null);
    if let Some(content) = payload.get("content").and_then(|c| c.as_array()) {
        for item in content {
            if item.get("type").and_then(|t| t.as_str()) == Some("text")
                && item
                    .get("text")
                    .and_then(|t| t.as_str())
                    .is_some_and(|t| !t.trim().is_empty())
            {
                return true;
            }
        }
    }
    let Ok(mut stmt) = db.prepare(
        "SELECT data FROM session_part
         WHERE session_id = ?1 AND message_id = ?2
         ORDER BY ordinal ASC",
    ) else {
        return false;
    };
    let rows = stmt.query_map([session_id, message_id], |r| r.get::<_, String>(0));
    if let Ok(rows) = rows {
        for row in rows.flatten() {
            if let Ok(part) = serde_json::from_str::<Json>(&row) {
                if part.get("type").and_then(|t| t.as_str()) == Some("text")
                    && part
                        .get("text")
                        .and_then(|t| t.as_str())
                        .is_some_and(|t| !t.trim().is_empty())
                {
                    return true;
                }
            }
        }
    }
    false
}

fn v2_status_from_last(
    msg_type: Option<&str>,
    last: &Json,
    assistant: &Json,
) -> (Option<String>, bool, bool) {
    let assistant_time_completed = last
        .pointer("/time/completed")
        .is_some_and(|v| !v.is_null())
        || assistant
            .pointer("/time/completed")
            .is_some_and(|v| !v.is_null());

    match msg_type {
        Some("idle") => {
            let outcome = last.get("outcome").and_then(|v| v.as_str());
            (
                Some("assistant".into()),
                outcome == Some("succeeded"),
                matches!(outcome, Some("failed") | Some("interrupted")),
            )
        }
        Some("assistant") => (
            Some("assistant".into()),
            last.pointer("/time/completed")
                .is_some_and(|v| !v.is_null()),
            last.get("error").is_some(),
        ),
        Some("user") => (Some("user".into()), false, false),
        other => (
            other.map(str::to_string),
            assistant_time_completed,
            assistant.get("error").is_some(),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn legacy_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE message (id TEXT, session_id TEXT, data TEXT, time_created INTEGER, time_updated INTEGER);
             CREATE TABLE part (message_id TEXT, session_id TEXT, data TEXT, time_created INTEGER);",
        )
        .unwrap();
        conn
    }

    fn v2_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT NOT NULL, time_created INTEGER NOT NULL);
             CREATE TABLE session_message (
               id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL, seq INTEGER NOT NULL,
               time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
             CREATE TABLE session_part (
               message_id TEXT NOT NULL, session_id TEXT NOT NULL, ordinal INTEGER NOT NULL,
               type TEXT NOT NULL, data TEXT NOT NULL);",
        )
        .unwrap();
        conn
    }

    #[test]
    fn legacy_stats_unchanged() {
        let db = legacy_db();
        db.execute_batch(
            "INSERT INTO message VALUES ('u','s','{\"role\":\"user\"}',1,1);
             INSERT INTO message VALUES ('a','s','{\"role\":\"assistant\",\"time\":{\"completed\":2}}',2,2);
             INSERT INTO part VALUES ('u','s','{\"type\":\"text\",\"text\":\"hello\"}',1);",
        )
        .unwrap();
        let stats = get_session_stats(&db, "s");
        assert_eq!(stats.last_role.as_deref(), Some("assistant"));
        assert!(stats.last_assistant_completed);
        assert_eq!(stats.summary, "hello");
    }

    #[test]
    fn v2_stats_use_session_message_and_idle_turn_end() {
        let db = v2_db();
        db.execute_batch(
            "INSERT INTO session_v2 VALUES ('ses_x','/repo',1);
             INSERT INTO session_message VALUES ('m1','ses_x','user',1,1,1,'{\"text\":\"PONG?\"}');
             INSERT INTO session_message VALUES ('m2','ses_x','assistant',2,2,3,'{\"time\":{\"created\":2,\"completed\":3},\"content\":[{\"type\":\"text\",\"text\":\"PONG\"}]}');
             INSERT INTO session_message VALUES ('m3','ses_x','idle',3,4,4,'{\"time\":{\"created\":4},\"outcome\":\"succeeded\"}');",
        )
        .unwrap();
        let stats = get_session_stats(&db, "ses_x");
        assert_eq!(stats.last_role.as_deref(), Some("assistant"));
        assert!(stats.last_assistant_completed);
        assert_eq!(stats.summary, "PONG?");
    }

    #[test]
    fn mixed_db_prefers_v2_activity_over_legacy_time_created() {
        let db = v2_db();
        db.execute_batch(
            "CREATE TABLE session (id TEXT, directory TEXT, time_created INTEGER);
             INSERT INTO session VALUES ('legacy-shell','/repo',999999);
             INSERT INTO session_v2 VALUES ('ses_resumed','/repo',100);
             INSERT INTO session_message VALUES ('m1','ses_resumed','user',1,1,5000,'{}');",
        )
        .unwrap();
        let row = schema::find_newest_session_for_directory(&db, "/repo").unwrap();
        assert_eq!(row.session_id, "ses_resumed");
    }

    #[test]
    fn idle_succeeded_requires_assistant_text_before_completed() {
        let db = v2_db();
        db.execute_batch(
            "INSERT INTO session_v2 VALUES ('ses_late','/repo',1);
             INSERT INTO session_message VALUES ('ma','ses_late','assistant',2,2,2,'{\"time\":{\"created\":2},\"content\":[]}');
             INSERT INTO session_message VALUES ('mi','ses_late','idle',3,4,4,'{\"outcome\":\"succeeded\"}');",
        )
        .unwrap();
        let stats = get_session_stats(&db, "ses_late");
        assert!(!stats.last_assistant_completed);
        db.execute_batch(
            "INSERT INTO session_part VALUES ('ma','ses_late',0,'text','{\"type\":\"text\",\"text\":\"PONG\"}');",
        )
        .unwrap();
        let stats = get_session_stats(&db, "ses_late");
        assert!(stats.last_assistant_completed);
    }

    #[test]
    fn failed_and_interrupted_idle_set_errored_not_completed() {
        let db = v2_db();
        db.execute_batch(
            "INSERT INTO session_v2 VALUES ('ses_f','/repo',1);
             INSERT INTO session_message VALUES ('mi','ses_f','idle',1,1,2,'{\"outcome\":\"failed\"}');",
        )
        .unwrap();
        let stats = get_session_stats(&db, "ses_f");
        assert!(!stats.last_assistant_completed);
        assert!(stats.last_assistant_errored);
        db.execute_batch(
            "INSERT INTO session_message VALUES ('mi2','ses_f','idle',2,3,4,'{\"outcome\":\"interrupted\"}');",
        )
        .unwrap();
        let stats = get_session_stats(&db, "ses_f");
        assert!(!stats.last_assistant_completed);
        assert!(stats.last_assistant_errored);
    }

    #[test]
    fn legacy_only_session_still_readable() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE session (id TEXT, directory TEXT, time_created INTEGER);
             CREATE TABLE message (id TEXT, session_id TEXT, data TEXT, time_created INTEGER, time_updated INTEGER);
             CREATE TABLE part (message_id TEXT, session_id TEXT, data TEXT, time_created INTEGER);
             INSERT INTO session VALUES ('old','/only-legacy',1);
             INSERT INTO message VALUES ('m','old','{\"role\":\"user\"}',1,1);
             INSERT INTO part VALUES ('m','old','{\"type\":\"text\",\"text\":\"legacy\"}',1);",
        )
        .unwrap();
        let row = schema::find_newest_session_for_directory(&conn, "/only-legacy").unwrap();
        assert_eq!(row.session_id, "old");
        let stats = get_session_stats(&conn, "old");
        assert_eq!(stats.summary, "legacy");
    }
}
