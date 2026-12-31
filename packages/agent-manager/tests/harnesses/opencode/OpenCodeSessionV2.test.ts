import Database from "better-sqlite3";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OpenCodeAgentMapper } from "../../../src/harnesses/opencode/OpenCodeAgentMapper.js";
import { OpenCodeSessionLocator } from "../../../src/harnesses/opencode/OpenCodeSessionLocator.js";
import { OpenCodeSessionParser } from "../../../src/harnesses/opencode/OpenCodeSessionParser.js";

describe("OpenCode 2.7 session storage", () => {
  let tmpDir: string;
  let dbPath: string;
  let db: Database.Database;
  let locator: OpenCodeSessionLocator;
  let parser: OpenCodeSessionParser;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-v2-"));
    dbPath = path.join(tmpDir, "opencode.db");
    db = new Database(dbPath);
    createV2Tables(db);
    locator = new OpenCodeSessionLocator(dbPath, new OpenCodeSessionParser());
    parser = new OpenCodeSessionParser();
  });

  afterEach(() => {
    locator.close();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("reads session_v2 rows and v2 idle turn status", () => {
    insertV2Session(db, { id: "ses_1", directory: "/repo", timeCreated: 1 });
    insertV2Message(db, {
      id: "mu",
      sessionId: "ses_1",
      type: "user",
      seq: 1,
      timeCreated: 10,
      timeUpdated: 10,
      data: { text: "Reply with exactly PONG" },
    });
    insertV2Message(db, {
      id: "ma",
      sessionId: "ses_1",
      type: "assistant",
      seq: 2,
      timeCreated: 20,
      timeUpdated: 30,
      data: {
        time: { created: 20, completed: 30 },
        content: [{ type: "text", text: "PONG" }],
      },
    });
    insertV2Message(db, {
      id: "mi",
      sessionId: "ses_1",
      type: "idle",
      seq: 3,
      timeCreated: 31,
      timeUpdated: 31,
      data: { outcome: "succeeded" },
    });

    const opened = locator.openDb();
    expect(locator.findSessionForDirectory(opened!, "/repo")?.sessionId).toBe("ses_1");
    const stats = parser.getSessionStats(db, "ses_1");
    expect(stats).toMatchObject({
      lastRole: "assistant",
      lastAssistantCompleted: true,
    });
    expect(parser.getConversation(db, "ses_1")).toEqual([
      { role: "user", content: "Reply with exactly PONG" },
      { role: "assistant", content: "PONG" },
    ]);

    const mapper = new OpenCodeAgentMapper(dbPath);
    const agent = mapper.mapSessionToAgent(
      { sessionId: "ses_1", directory: "/repo", timeCreated: 1 },
      stats,
      { pid: 42, command: "opencode", cwd: "/repo" },
    );
    expect(agent.status).toBe("waiting");
  });

  it("prefers active v2 over a newer frozen legacy shell in mixed databases", () => {
    createLegacyTables(db);
    db.prepare("INSERT INTO session (id, directory, time_created) VALUES (?, ?, ?)").run(
      "legacy-frozen",
      "/repo",
      9_999_999,
    );
    insertV2Session(db, { id: "ses_resumed", directory: "/repo", timeCreated: 100 });
    insertV2Message(db, {
      id: "mu",
      sessionId: "ses_resumed",
      type: "user",
      seq: 1,
      timeCreated: 1,
      timeUpdated: 5_000,
      data: { text: "recent" },
    });

    const opened = locator.openDb();
    expect(locator.findSessionForDirectory(opened!, "/repo")?.sessionId).toBe("ses_resumed");
  });

  it("keeps legacy-only transcript and stats behavior", () => {
    createLegacyTables(db);
    db.prepare("INSERT INTO session (id, directory, time_created) VALUES (?, ?, ?)").run(
      "legacy-only",
      "/legacy",
      100,
    );
    insertLegacyUserMessage(db, {
      sessionId: "legacy-only",
      messageId: "m1",
      text: "legacy prompt",
      timeCreated: 100,
    });

    expect(parser.getSessionStats(db, "legacy-only").summary).toBe("legacy prompt");
    expect(parser.getConversation(db, "legacy-only")).toEqual([
      { role: "user", content: "legacy prompt" },
    ]);
  });

  it("loads assistant text from session_part and maps failed idle turns to waiting", () => {
    insertV2Session(db, { id: "ses_fail", directory: "/repo", timeCreated: 1 });
    insertV2Message(db, {
      id: "mu",
      sessionId: "ses_fail",
      type: "user",
      seq: 1,
      timeCreated: 1,
      timeUpdated: 1,
      data: { text: "go" },
    });
    insertV2Message(db, {
      id: "ma",
      sessionId: "ses_fail",
      type: "assistant",
      seq: 2,
      timeCreated: 2,
      timeUpdated: 2,
      data: { time: { created: 2 }, content: [] },
    });
    db.prepare(
      "INSERT INTO session_part (message_id, session_id, ordinal, type, data) VALUES (?, ?, ?, ?, ?)",
    ).run("ma", "ses_fail", 0, "text", JSON.stringify({ type: "text", text: "from part" }));
    insertV2Message(db, {
      id: "mi",
      sessionId: "ses_fail",
      type: "idle",
      seq: 3,
      timeCreated: 3,
      timeUpdated: 4,
      data: { outcome: "failed", error: { message: "stub failure" } },
    });

    expect(parser.getConversation(db, "ses_fail")).toEqual([
      { role: "user", content: "go" },
      { role: "assistant", content: "from part" },
    ]);
    const stats = parser.getSessionStats(db, "ses_fail");
    expect(stats.lastAssistantErrored).toBe(true);
    const mapper = new OpenCodeAgentMapper(dbPath);
    expect(
      mapper.mapSessionToAgent(
        { sessionId: "ses_fail", directory: "/repo", timeCreated: 1 },
        stats,
        { pid: 1, command: "opencode", cwd: "/repo" },
      ).status,
    ).toBe("waiting");
  });
});

function createV2Tables(database: Database.Database): void {
  database.exec(`
    CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT NOT NULL, time_created INTEGER NOT NULL);
    CREATE TABLE session_message (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      type TEXT NOT NULL,
      seq INTEGER NOT NULL,
      time_created INTEGER NOT NULL,
      time_updated INTEGER NOT NULL,
      data TEXT NOT NULL
    );
    CREATE TABLE session_part (
      message_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      type TEXT NOT NULL,
      data TEXT NOT NULL
    );
  `);
}

function createLegacyTables(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS session (id TEXT, directory TEXT, time_created INTEGER);
    CREATE TABLE IF NOT EXISTS message (id TEXT, session_id TEXT, data TEXT, time_created INTEGER, time_updated INTEGER);
    CREATE TABLE IF NOT EXISTS part (message_id TEXT, session_id TEXT, data TEXT, time_created INTEGER);
  `);
}

function insertV2Session(
  database: Database.Database,
  input: { id: string; directory: string; timeCreated: number },
): void {
  database
    .prepare("INSERT INTO session_v2 (id, directory, time_created) VALUES (?, ?, ?)")
    .run(input.id, input.directory, input.timeCreated);
}

function insertV2Message(
  database: Database.Database,
  input: {
    id: string;
    sessionId: string;
    type: string;
    seq: number;
    timeCreated: number;
    timeUpdated: number;
    data: unknown;
  },
): void {
  database
    .prepare(
      `INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.id,
      input.sessionId,
      input.type,
      input.seq,
      input.timeCreated,
      input.timeUpdated,
      JSON.stringify(input.data),
    );
}

function insertLegacyUserMessage(
  database: Database.Database,
  input: { sessionId: string; messageId: string; text: string; timeCreated: number },
): void {
  database
    .prepare(
      "INSERT INTO message (id, session_id, data, time_created, time_updated) VALUES (?, ?, ?, ?, ?)",
    )
    .run(
      input.messageId,
      input.sessionId,
      JSON.stringify({ role: "user" }),
      input.timeCreated,
      input.timeCreated,
    );
  database
    .prepare("INSERT INTO part (message_id, session_id, data, time_created) VALUES (?, ?, ?, ?)")
    .run(
      input.messageId,
      input.sessionId,
      JSON.stringify({ type: "text", text: input.text }),
      input.timeCreated,
    );
}
