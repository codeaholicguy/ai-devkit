import Database from "better-sqlite3";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OpenCodeSessionLocator } from "../../../src/harnesses/opencode/OpenCodeSessionLocator.js";
import { OpenCodeSessionParser } from "../../../src/harnesses/opencode/OpenCodeSessionParser.js";
import { OpenCodeAgentMapper } from "../../../src/harnesses/opencode/OpenCodeAgentMapper.js";

describe("OpenCode 2.x session_v2 / session_message", () => {
  let tmpDir: string;
  let dbPath: string;
  let db: Database.Database;
  let locator: OpenCodeSessionLocator;
  let parser: OpenCodeSessionParser;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-v2-test-"));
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

  it("discovers sessions from session_v2 only databases", () => {
    insertV2Session(db, { id: "ses_live", directory: "/repo", timeCreated: 1000 });
    const opened = locator.openDb();
    expect(locator.findSessionForDirectory(opened!, "/repo")).toEqual({
      sessionId: "ses_live",
      directory: "/repo",
      timeCreated: 1000,
    });
  });

  it("prefers active v2 over frozen legacy shell even when legacy time_created is newer", () => {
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
      seq: 4,
      timeCreated: 1,
      timeUpdated: 5_000,
      data: { text: "recent" },
    });

    const opened = locator.openDb();
    expect(locator.findSessionForDirectory(opened!, "/repo")?.sessionId).toBe("ses_resumed");
  });

  it("still reads a legacy-only session transcript", () => {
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

  it("reads v2 messages, content parts, and idle turn completion for status", () => {
    insertV2Session(db, { id: "ses_1", directory: "/repo", timeCreated: 1 });
    insertV2Message(db, {
      id: "mu1",
      sessionId: "ses_1",
      type: "user",
      seq: 1,
      timeCreated: 10,
      timeUpdated: 10,
      data: { text: "Reply with exactly PONG" },
    });
    insertV2Message(db, {
      id: "ma1",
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
      id: "mi1",
      sessionId: "ses_1",
      type: "idle",
      seq: 3,
      timeCreated: 31,
      timeUpdated: 31,
      data: { time: { created: 31 }, outcome: "succeeded" },
    });

    const stats = parser.getSessionStats(db, "ses_1");
    expect(stats).toMatchObject({
      lastRole: "assistant",
      lastAssistantCompleted: true,
      summary: "Reply with exactly PONG",
    });
    expect(parser.getConversation(db, "ses_1")).toEqual([
      { role: "user", content: "Reply with exactly PONG" },
      { role: "assistant", content: "PONG" },
    ]);

    const mapper = new OpenCodeAgentMapper(dbPath);
    const agent = mapper.mapSessionToAgent(
      { sessionId: "ses_1", directory: "/repo", timeCreated: 1 },
      stats,
      {
        pid: 42,
        ppid: 1,
        tty: "pts/0",
        command: "opencode",
        cwd: "/repo",
        startTime: new Date(),
      },
    );
    expect(agent.status).toBe("waiting");
    expect(agent.sessionFilePath).toBe(`${dbPath}::ses_1`);
  });

  it("does not list the same session id twice when it exists in legacy and v2 tables", () => {
    createLegacyTables(db);
    db.prepare("INSERT INTO session (id, directory, time_created) VALUES (?, ?, ?)").run(
      "shared",
      "/repo",
      1,
    );
    insertV2Session(db, { id: "shared", directory: "/repo", timeCreated: 1 });
    locator.openDb();
    const summaries = locator.listSessions();
    expect(summaries.filter((s) => s.sessionId === "shared")).toHaveLength(1);
  });

  it("marks tool-only turns waiting after idle succeeded without assistant text", () => {
    insertV2Session(db, { id: "ses_tool", directory: "/repo", timeCreated: 1 });
    insertV2Message(db, {
      id: "ma",
      sessionId: "ses_tool",
      type: "assistant",
      seq: 7,
      timeCreated: 1,
      timeUpdated: 2,
      data: { time: { created: 1 }, content: [] },
    });
    insertV2Message(db, {
      id: "mi",
      sessionId: "ses_tool",
      type: "idle",
      seq: 13,
      timeCreated: 3,
      timeUpdated: 3,
      data: { outcome: "succeeded" },
    });
    db.prepare(
      "INSERT INTO session_part (message_id, session_id, ordinal, type, data) VALUES (?, ?, ?, ?, ?)",
    ).run("ma", "ses_tool", 0, "tool", JSON.stringify({ type: "tool", tool: "read_file" }));
    const stats = parser.getSessionStats(db, "ses_tool");
    expect(stats.lastAssistantCompleted).toBe(true);
    const mapper = new OpenCodeAgentMapper(dbPath);
    const agent = mapper.mapSessionToAgent(
      { sessionId: "ses_tool", directory: "/repo", timeCreated: 1 },
      stats,
      { pid: 1, command: "opencode", cwd: "/repo" },
    );
    expect(agent.status).toBe("waiting");
  });

  it("marks empty assistant turns waiting after idle succeeded", () => {
    insertV2Session(db, { id: "ses_empty", directory: "/repo", timeCreated: 1 });
    insertV2Message(db, {
      id: "ma",
      sessionId: "ses_empty",
      type: "assistant",
      seq: 7,
      timeCreated: 1,
      timeUpdated: 2,
      data: { time: { created: 1 }, content: [] },
    });
    insertV2Message(db, {
      id: "mi",
      sessionId: "ses_empty",
      type: "idle",
      seq: 13,
      timeCreated: 3,
      timeUpdated: 3,
      data: { outcome: "succeeded" },
    });
    const stats = parser.getSessionStats(db, "ses_empty");
    expect(stats.lastAssistantCompleted).toBe(true);
    expect(
      new OpenCodeAgentMapper(dbPath).mapSessionToAgent(
        { sessionId: "ses_empty", directory: "/repo", timeCreated: 1 },
        stats,
        { pid: 1, command: "opencode", cwd: "/repo" },
      ).status,
    ).toBe("waiting");
  });

  it("maps failed and interrupted idle to waiting without completed assistant flag", () => {
    insertV2Session(db, { id: "ses_fail", directory: "/repo", timeCreated: 1 });
    insertV2Message(db, {
      id: "mi",
      sessionId: "ses_fail",
      type: "idle",
      seq: 27,
      timeCreated: 1,
      timeUpdated: 2,
      data: { outcome: "failed", error: { message: "stub failure" } },
    });
    const stats = parser.getSessionStats(db, "ses_fail");
    expect(stats.lastAssistantCompleted).toBe(false);
    expect(stats.lastAssistantErrored).toBe(true);
    const mapper = new OpenCodeAgentMapper(dbPath);
    const agent = mapper.mapSessionToAgent(
      { sessionId: "ses_fail", directory: "/repo", timeCreated: 1 },
      stats,
      {
        pid: 1,
        ppid: 0,
        tty: "pts/0",
        command: "opencode",
        cwd: "/repo",
        startTime: new Date(),
      },
    );
    expect(agent.status).toBe("waiting");

    insertV2Message(db, {
      id: "mi2",
      sessionId: "ses_fail",
      type: "idle",
      seq: 30,
      timeCreated: 3,
      timeUpdated: 4,
      data: { outcome: "interrupted" },
    });
    const interrupted = parser.getSessionStats(db, "ses_fail");
    expect(interrupted.lastAssistantErrored).toBe(true);
    expect(interrupted.lastAssistantCompleted).toBe(false);
  });

  it("does not complete wait when the last row is user even if a prior turn finished", () => {
    const now = Date.now();
    insertV2Session(db, { id: "ses_u", directory: "/repo", timeCreated: 1 });
    insertV2Message(db, {
      id: "ma",
      sessionId: "ses_u",
      type: "assistant",
      seq: 7,
      timeCreated: 1,
      timeUpdated: now - 1000,
      data: {
        time: { created: 1, completed: now - 1000 },
        content: [{ type: "text", text: "PONG" }],
      },
    });
    insertV2Message(db, {
      id: "mi",
      sessionId: "ses_u",
      type: "idle",
      seq: 13,
      timeCreated: now - 999,
      timeUpdated: now - 999,
      data: { outcome: "succeeded" },
    });
    insertV2Message(db, {
      id: "mu2",
      sessionId: "ses_u",
      type: "user",
      seq: 16,
      timeCreated: now,
      timeUpdated: now,
      data: { text: "second message" },
    });
    const stats = parser.getSessionStats(db, "ses_u");
    expect(stats.lastRole).toBe("user");
    expect(stats.lastAssistantCompleted).toBe(false);
  });

  it("loads assistant items from session_part when content is empty", () => {
    insertV2Session(db, { id: "ses_p", directory: "/repo", timeCreated: 1 });
    insertV2Message(db, {
      id: "mu",
      sessionId: "ses_p",
      type: "user",
      seq: 1,
      timeCreated: 1,
      timeUpdated: 1,
      data: { text: "go" },
    });
    insertV2Message(db, {
      id: "ma",
      sessionId: "ses_p",
      type: "assistant",
      seq: 2,
      timeCreated: 2,
      timeUpdated: 2,
      data: { time: { created: 2 }, content: [] },
    });
    db.prepare(
      "INSERT INTO session_part (message_id, session_id, ordinal, type, data) VALUES (?, ?, ?, ?, ?)",
    ).run("ma", "ses_p", 0, "text", JSON.stringify({ type: "text", text: "from part table" }));

    expect(parser.getConversation(db, "ses_p")).toEqual([
      { role: "user", content: "go" },
      { role: "assistant", content: "from part table" },
    ]);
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
