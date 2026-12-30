import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { findNewestSessionForDirectory } from "../../../src/harnesses/opencode/OpenCodeSchema.js";

const DIR = "/big-repo";

describe("OpenCodeSchema directory lookup at scale", () => {
  it("resolves newest session for 1k sessions and 100k messages in one directory", () => {
    const db = new Database(":memory:");
    db.exec(`
      CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
      CREATE TABLE session_message (
        id TEXT, session_id TEXT, type TEXT, seq INTEGER,
        time_created INTEGER, time_updated INTEGER, data TEXT);
    `);
    const insertSession = db.prepare(
      "INSERT INTO session_v2 (id, directory, time_created) VALUES (?, ?, ?)",
    );
    const insertMsg = db.prepare(
      `INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data)
       VALUES (?, ?, 'user', 1, ?, ?, '{}')`,
    );
    const tx = db.transaction(() => {
      for (let i = 0; i < 1000; i += 1) {
        insertSession.run(`ses_${i}`, DIR, i);
      }
      for (let m = 0; m < 100_000; m += 1) {
        const sid = `ses_${m % 1000}`;
        insertMsg.run(`m_${m}`, sid, m, m);
      }
    });
    tx();

    const legacyOnly = new Database(":memory:");
    legacyOnly.exec("CREATE TABLE session (id TEXT, directory TEXT, time_created INTEGER)");
    const legIns = legacyOnly.prepare(
      "INSERT INTO session (id, directory, time_created) VALUES (?, ?, ?)",
    );
    const legTx = legacyOnly.transaction(() => {
      for (let i = 0; i < 1000; i += 1) {
        legIns.run(`ses_${i}`, DIR, i);
      }
    });
    legTx();

    const legacyStart = performance.now();
    const legacyRow = legacyOnly
      .prepare(
        "SELECT id FROM session WHERE directory = ? ORDER BY time_created DESC LIMIT 1",
      )
      .get(DIR) as { id: string };
    const legacyMs = performance.now() - legacyStart;

    const v2Start = performance.now();
    const winner = findNewestSessionForDirectory(db, DIR);
    const v2Ms = performance.now() - v2Start;

    expect(winner?.id).toBe("ses_999");
    expect(v2Ms).toBeLessThan(2500);
    // eslint-disable-next-line no-console -- perf evidence for #513
    console.log(
      `lookup_ms legacy=${legacyMs.toFixed(1)} v2_mixed=${v2Ms.toFixed(1)} winner=${winner?.id}`,
    );

    db.close();
    legacyOnly.close();
  });
});