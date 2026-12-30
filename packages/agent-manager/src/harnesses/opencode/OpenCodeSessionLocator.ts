import * as fs from "fs";
import * as path from "path";
import Database from "better-sqlite3";
import type { ListSessionsOptions, SessionSummary } from "../../adapters/AgentAdapter.js";
import { OpenCodeSessionParser } from "./OpenCodeSessionParser.js";
import {
  assignSessionsToProcesses,
  findNewestSessionForDirectory,
  findSessionById,
  findSessionForProcess,
  listAllSessions,
} from "./OpenCodeSchema.js";
import type { ProcessInfo } from "../../adapters/AgentAdapter.js";
import { homeDir } from "../shared.js";

const SESSION_REF_SEP = "::";

function encodeOpenCodeSessionRef(dbPath: string, sessionId: string): string {
  return `${dbPath}${SESSION_REF_SEP}${sessionId}`;
}

export interface OpenCodeSession {
  sessionId: string;
  directory: string;
  timeCreated: number;
}

interface OpenCodeSessionRow {
  id: string;
  directory: string;
  timeCreated: number;
}

export class OpenCodeSessionLocator {
  private readonly dbPath: string;
  private db: Database.Database | null = null;

  constructor(
    dbPath = OpenCodeSessionLocator.resolveDbPath(),
    private readonly parser: OpenCodeSessionParser = new OpenCodeSessionParser(),
  ) {
    this.dbPath = dbPath;
  }

  static resolveDbPath(): string {
    const xdg = process.env.XDG_DATA_HOME;
    const base = xdg || path.join(homeDir(), ".local", "share");
    return path.join(base, "opencode", "opencode.db");
  }

  openDb(): Database.Database | null {
    if (this.db) return this.db;
    if (!fs.existsSync(this.dbPath)) return null;

    try {
      this.db = new Database(this.dbPath, { readonly: true });
      return this.db;
    } catch {
      return null;
    }
  }

  close(): void {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        /* ignore */
      }
      this.db = null;
    }
  }

  findSessionForDirectory(db: Database.Database, directory: string): OpenCodeSession | null {
    const row = findNewestSessionForDirectory(db, directory);
    if (!row) return null;
    return { sessionId: row.id, directory: row.directory, timeCreated: row.timeCreated };
  }

  findSessionForProcess(
    db: Database.Database,
    directory: string,
    processStartMs: number | undefined,
    reservedSessionIds?: ReadonlySet<string>,
  ): OpenCodeSession | null {
    const row = findSessionForProcess(db, directory, processStartMs, reservedSessionIds);
    if (!row) return null;
    return { sessionId: row.id, directory: row.directory, timeCreated: row.timeCreated };
  }

  assignSessionsToProcesses(
    db: Database.Database,
    processes: ProcessInfo[],
  ): Map<number, OpenCodeSession> {
    const probes = processes
      .filter((proc): proc is ProcessInfo & { cwd: string; startTime: Date } =>
        Boolean(proc.cwd && proc.startTime),
      )
      .map((proc) => ({
        pid: proc.pid,
        cwd: proc.cwd,
        startTimeMs: proc.startTime.getTime(),
      }));

    const rows = assignSessionsToProcesses(db, probes);
    const out = new Map<number, OpenCodeSession>();
    for (const [pid, row] of rows) {
      out.set(pid, {
        sessionId: row.id,
        directory: row.directory,
        timeCreated: row.timeCreated,
      });
    }
    return out;
  }

  listSessions(opts?: ListSessionsOptions): SessionSummary[] {
    const db = this.openDb();
    if (!db) return [];

    try {
      const rows = listAllSessions(db);
      const summaries: SessionSummary[] = [];

      for (const row of rows) {
        if (opts?.cwd !== undefined && row.directory !== opts.cwd) continue;

        summaries.push(
          this.toSessionSummary(db, {
            id: row.id,
            directory: row.directory,
            timeCreated: row.timeCreated,
          }),
        );
      }

      return summaries;
    } catch {
      this.close();
      return [];
    }
  }

  findSessionsById(sessionId: string): SessionSummary[] {
    const db = this.openDb();
    if (!db) return [];

    try {
      const row = findSessionById(db, sessionId);
      return row
        ? [
            this.toSessionSummary(db, {
              id: row.id,
              directory: row.directory,
              timeCreated: row.timeCreated,
            }),
          ]
        : [];
    } catch {
      this.close();
      return [];
    }
  }

  private toSessionSummary(db: Database.Database, row: OpenCodeSessionRow): SessionSummary {
    const stats = this.parser.getSessionStats(db, row.id);
    const lastActive =
      stats.lastTimeUpdated > 0 ? new Date(stats.lastTimeUpdated) : new Date(row.timeCreated);

    return {
      type: "opencode",
      sessionId: row.id,
      cwd: row.directory,
      firstUserMessage: stats.summary,
      lastActive,
      startedAt: new Date(row.timeCreated),
      sessionFilePath: encodeOpenCodeSessionRef(this.dbPath, row.id),
    };
  }

  get dbFilePath(): string {
    return this.dbPath;
  }
}
