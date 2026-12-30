import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import {
  findNewestSessionForDirectory,
  isLegacyOnlyOpenCodeDatabase,
} from "../../../src/harnesses/opencode/OpenCodeSchema.js";

describe("OpenCodeSchema session selection", () => {
  it("uses time_created DESC for legacy-only databases", () => {
    const db = new Database(":memory:");
    db.exec(`
      CREATE TABLE session (id TEXT, directory TEXT, time_created INTEGER);
      CREATE TABLE message (id TEXT, session_id TEXT, time_updated INTEGER);
      INSERT INTO session VALUES ('ses_old','/repo',100),('ses_new','/repo',200);
      INSERT INTO message VALUES ('m1','ses_old',99999);
    `);
    expect(isLegacyOnlyOpenCodeDatabase(db)).toBe(true);
    expect(findNewestSessionForDirectory(db, "/repo")?.id).toBe("ses_new");
    db.close();
  });

  it("prefers message activity when v2 storage is in use", () => {
    const db = new Database(":memory:");
    db.exec(`
      CREATE TABLE session_v2 (id TEXT, directory TEXT, time_created INTEGER);
      CREATE TABLE session_message (
        id TEXT, session_id TEXT, type TEXT, seq INTEGER,
        time_created INTEGER, time_updated INTEGER, data TEXT);
      INSERT INTO session_v2 VALUES ('ses_old','/repo',100),('ses_new','/repo',200);
      INSERT INTO session_message VALUES ('m','ses_old','user',1,1,5000,'{}');
    `);
    expect(isLegacyOnlyOpenCodeDatabase(db)).toBe(false);
    expect(findNewestSessionForDirectory(db, "/repo")?.id).toBe("ses_old");
    db.close();
  });
});