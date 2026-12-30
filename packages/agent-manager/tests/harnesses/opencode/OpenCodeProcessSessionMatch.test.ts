import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assignSessionsToProcesses } from "../../../src/harnesses/opencode/OpenCodeSchema.js";

describe("OpenCode process session assignment", () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(":memory:");
    db.exec(`
      CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
      CREATE TABLE session_message (
        id TEXT, session_id TEXT, type TEXT, seq INTEGER,
        time_created INTEGER, time_updated INTEGER, data TEXT
      );
    `);
  });

  afterEach(() => {
    db.close();
  });

  it("does not attribute a session whose only activity ended before the process started", () => {
    db.prepare("INSERT INTO session_v2 VALUES (?, ?, ?)").run("ses_old", "/repo", 1_000);
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run("mi", "ses_old", "idle", 1, 5_000, 5_000, '{"outcome":"succeeded"}');

    const assigned = assignSessionsToProcesses(db, [
      { pid: 50, cwd: "/repo", startTimeMs: 10_000 },
    ]);

    expect(assigned.get(50)).toBeUndefined();
  });

  it("does not pin a new process to a session that finished before it started", () => {
    const oldStart = 1_000;
    const oldDone = 5_000;
    const newProcStart = 20_000;
    const newSessionCreated = 21_000;

    db.prepare("INSERT INTO session_v2 VALUES (?, ?, ?)").run("ses_old", "/repo", oldStart);
    db.prepare("INSERT INTO session_v2 VALUES (?, ?, ?)").run("ses_new", "/repo", newSessionCreated);
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run("mu", "ses_old", "user", 1, oldStart, oldStart, "{}");
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run("mi", "ses_old", "idle", 2, oldDone, oldDone, '{"outcome":"succeeded"}');
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run("nu", "ses_new", "user", 1, newSessionCreated + 100, newSessionCreated + 100, "{}");

    const assigned = assignSessionsToProcesses(db, [
      { pid: 100, cwd: "/repo", startTimeMs: newProcStart },
    ]);

    expect(assigned.get(100)?.id).toBe("ses_new");
  });

  it("pairs two concurrent processes to distinct sessions in the same directory", () => {
    db.prepare("INSERT INTO session_v2 VALUES (?, ?, ?)").run("ses_a", "/repo", 11_000);
    db.prepare("INSERT INTO session_v2 VALUES (?, ?, ?)").run("ses_b", "/repo", 41_000);
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run("a-u", "ses_a", "user", 1, 12_000, 12_000, "{}");
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run("b-u", "ses_b", "user", 1, 42_000, 42_000, "{}");

    const assigned = assignSessionsToProcesses(db, [
      { pid: 1, cwd: "/repo", startTimeMs: 10_500 },
      { pid: 2, cwd: "/repo", startTimeMs: 40_500 },
    ]);

    expect(assigned.get(1)?.id).toBe("ses_a");
    expect(assigned.get(2)?.id).toBe("ses_b");
  });

  it("leaves B unassigned when A's session stays active after B started", () => {
    db.prepare("INSERT INTO session_v2 VALUES (?, ?, ?)").run("ses_a", "/repo", 10_000);
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run("u1", "ses_a", "user", 1, 10_500, 10_500, "{}");
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run("i1", "ses_a", "idle", 2, 25_000, 25_000, '{"outcome":"succeeded"}');

    const assigned = assignSessionsToProcesses(db, [
      { pid: 1, cwd: "/repo", startTimeMs: 11_000 },
      { pid: 2, cwd: "/repo", startTimeMs: 20_000 },
    ]);

    expect(assigned.get(1)?.id).toBe("ses_a");
    expect(assigned.get(2)).toBeUndefined();
  });

  it("keeps a resumed session for A when B has no session yet", () => {
    db.prepare("INSERT INTO session_v2 VALUES (?, ?, ?)").run("ses_resume", "/repo", 1_000);
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run("ru", "ses_resume", "user", 1, 12_000, 12_000, '{"text":"continued"}');

    const assigned = assignSessionsToProcesses(db, [
      { pid: 10, cwd: "/repo", startTimeMs: 11_000 },
      { pid: 20, cwd: "/repo", startTimeMs: 30_000 },
    ]);

    expect(assigned.get(10)?.id).toBe("ses_resume");
    expect(assigned.get(20)).toBeUndefined();
  });

  it("does not steal a late-created session from the process that prompted first (v2)", () => {
    const procAStart = 10_000;
    const procBStart = 12_000;
    const sessionCreated = 60_000;

    db.prepare("INSERT INTO session_v2 VALUES (?, ?, ?)").run("ses_late", "/repo", sessionCreated);
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(
      "u-late",
      "ses_late",
      "user",
      1,
      sessionCreated,
      sessionCreated,
      '{"text":"Reply with exactly PONG"}',
    );

    const assigned = assignSessionsToProcesses(db, [
      { pid: 1, cwd: "/repo", startTimeMs: procAStart },
      { pid: 2, cwd: "/repo", startTimeMs: procBStart },
    ]);

    expect(assigned.get(1)).toBeUndefined();
    expect(assigned.get(2)).toBeUndefined();
  });

  it("binds a late session to the process whose send hint matches the first user message (v2)", () => {
    const procAStart = 10_000;
    const procBStart = 12_000;
    const sessionCreated = 60_000;
    const sentAtMs = 59_500;

    db.prepare("INSERT INTO session_v2 VALUES (?, ?, ?)").run("ses_late", "/repo", sessionCreated);
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(
      "u-late",
      "ses_late",
      "user",
      1,
      sessionCreated,
      sessionCreated,
      '{"text":"Reply with exactly PONG"}',
    );

    const assigned = assignSessionsToProcesses(
      db,
      [
        { pid: 1, cwd: "/repo", startTimeMs: procAStart },
        { pid: 2, cwd: "/repo", startTimeMs: procBStart },
      ],
      {
        sendHints: [
          {
            pid: 1,
            cwd: "/repo",
            prompt: "Reply with exactly PONG",
            sentAtMs,
          },
        ],
      },
    );

    expect(assigned.get(1)?.id).toBe("ses_late");
    expect(assigned.get(2)).toBeUndefined();
  });

  it("does not steal a late-created session when two idle processes share a cwd (legacy)", () => {
    db.exec(`
      CREATE TABLE session (id TEXT, directory TEXT, time_created INTEGER);
      CREATE TABLE message (id TEXT, session_id TEXT, data TEXT, time_created INTEGER, time_updated INTEGER);
      CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, data TEXT, time_created INTEGER);
    `);
    const sessionCreated = 60_000;
    db.prepare("INSERT INTO session VALUES (?, ?, ?)").run("legacy-late", "/repo", sessionCreated);
    db.prepare("INSERT INTO message VALUES (?, ?, ?, ?, ?)").run(
      "m1",
      "legacy-late",
      '{"role":"user"}',
      sessionCreated,
      sessionCreated,
    );
    db.prepare("INSERT INTO part VALUES (?, ?, ?, ?, ?)").run(
      "p1",
      "m1",
      "legacy-late",
      '{"type":"text","text":"hello legacy"}',
      sessionCreated,
    );

    const assigned = assignSessionsToProcesses(db, [
      { pid: 1, cwd: "/repo", startTimeMs: 10_000 },
      { pid: 2, cwd: "/repo", startTimeMs: 12_000 },
    ]);

    expect(assigned.get(1)).toBeUndefined();
    expect(assigned.get(2)).toBeUndefined();
  });

  it("keeps a resumed session when new activity happens after the process started", () => {
    const sessionCreated = 1_000;
    const processStart = 50_000;
    const resumedActivity = 55_000;

    db.prepare("INSERT INTO session_v2 VALUES (?, ?, ?)").run("ses_resume", "/repo", sessionCreated);
    db.prepare(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run("ru", "ses_resume", "user", 1, resumedActivity, resumedActivity, '{"text":"continue"}');

    const assigned = assignSessionsToProcesses(db, [
      { pid: 77, cwd: "/repo", startTimeMs: processStart },
    ]);

    expect(assigned.get(77)?.id).toBe("ses_resume");
  });
});