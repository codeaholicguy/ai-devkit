import * as fs from "fs";
import * as path from "path";
import type {
  AgentAdapter,
  AgentInfo,
  ProcessInfo,
  ConversationMessage,
  ConversationOptions,
  SessionSummary,
  ListSessionsOptions,
  AgentDetectionContext,
} from "../../adapters/AgentAdapter.js";
import { executableBasename } from "../../utils/process.js";
import { AgentRegistry } from "../../utils/AgentRegistry.js";
import { PiAgentMapper } from "./PiAgentMapper.js";
import { PiSessionLocator } from "./PiSessionLocator.js";
import { PiSessionParser } from "./PiSessionParser.js";
import { PiSessionTracker } from "./PiSessionTracker.js";
import { findHarnessProcesses, homeDir } from "../shared.js";

interface MappedAgentResult {
  agents: AgentInfo[];
  fallback: ProcessInfo[];
}

interface SessionFileMatch {
  process: ProcessInfo;
  filePath: string;
}

export class PiAdapter implements AgentAdapter {
  readonly type = "pi" as const;
  readonly processNames = ["pi", "node"] as const;

  private readonly piSessionsDir: string;
  private readonly trackerPath: string;
  private readonly registry: AgentRegistry;
  private readonly parser: PiSessionParser;
  private readonly mapper: PiAgentMapper;
  /** Kept across refreshes so live discovery can reuse its head and no-match caches. */
  private readonly liveLocator: PiSessionLocator;

  constructor(registry: AgentRegistry = AgentRegistry.default()) {
    const piAgentDir = path.join(homeDir(), ".pi", "agent");
    this.piSessionsDir = path.join(piAgentDir, "sessions");
    this.trackerPath = path.join(piAgentDir, "sessions.json");
    this.registry = registry;
    this.parser = new PiSessionParser();
    this.mapper = new PiAgentMapper(this.parser);
    this.liveLocator = this.createLocator();
  }

  canHandle(processInfo: ProcessInfo): boolean {
    return this.isPiExecutable(processInfo.command);
  }

  async detectAgents(context?: AgentDetectionContext): Promise<AgentInfo[]> {
    try {
      return await this.detectRunningAgents(context);
    } finally {
      // Drop cached summaries for sessions that were not part of this refresh
      this.parser.pruneSessionCache();
    }
  }

  private async detectRunningAgents(context?: AgentDetectionContext): Promise<AgentInfo[]> {
    const processes = await this.getPiProcesses(context);
    if (processes.length === 0) return [];

    // Same stage order as CodexAdapter: the pid→session mapping file the
    // pi-session-tracker extension rewrites on every session_start is the
    // only source that follows a session restart inside the same process,
    // so it must win over the registry cache (which would otherwise pin
    // the dead session file forever as long as it still exists on disk).
    const trackerResult = this.mapTrackerMatches(processes);
    const cacheResult = this.mapRegistryCache(trackerResult.fallback);
    const locatorResult = this.liveLocator.matchRunningProcesses(cacheResult.fallback);
    const legacyResult = this.mapLegacyMatches(locatorResult.legacyMatches);
    const unmatchedProcesses = this.findUnmatchedProcesses(
      locatorResult.fallback,
      legacyResult.agents,
    );

    return [
      ...trackerResult.agents,
      ...cacheResult.agents,
      ...legacyResult.agents,
      ...trackerResult.ephemeral.map((processInfo) => this.mapper.mapProcessOnlyAgent(processInfo)),
      ...unmatchedProcesses.map((processInfo) => this.mapper.mapProcessOnlyAgent(processInfo)),
    ];
  }

  getConversation(sessionFilePath: string, options?: ConversationOptions): ConversationMessage[] {
    return this.parser.getConversation(sessionFilePath, options);
  }

  async listSessions(opts?: ListSessionsOptions): Promise<SessionSummary[]> {
    const summaries: SessionSummary[] = [];

    for (const filePath of this.createLocator().discoverHistoricalSessionFiles()) {
      const summary = this.parser.fileToSessionSummary(filePath);
      if (!summary) continue;
      if (opts?.cwd !== undefined && summary.cwd !== opts.cwd) continue;
      summaries.push(summary);
    }

    return summaries;
  }

  async findSessionsById(sessionId: string): Promise<SessionSummary[]> {
    const summaries: SessionSummary[] = [];
    const filePaths = this.createLocator().findHistoricalSessionFilesById(sessionId);
    for (const filePath of filePaths) {
      const summary = this.parser.fileToSessionSummary(filePath);
      if (summary?.sessionId === sessionId) summaries.push(summary);
    }

    if (summaries.length > 0) return summaries;
    return (await this.listSessions()).filter((summary) => summary.sessionId === sessionId);
  }

  private async getPiProcesses(context?: AgentDetectionContext): Promise<ProcessInfo[]> {
    return (await findHarnessProcesses(this, context)).processes;
  }

  private createLocator(): PiSessionLocator {
    return new PiSessionLocator({ sessionsDir: this.piSessionsDir }, this.parser);
  }

  private createTracker(): PiSessionTracker {
    return new PiSessionTracker({
      sessionsDir: this.piSessionsDir,
      trackerPath: this.trackerPath,
    });
  }

  private mapRegistryCache(processes: ProcessInfo[]): MappedAgentResult {
    const matches: SessionFileMatch[] = [];
    const fallback: ProcessInfo[] = [];
    const byPid = new Map(this.registry.list().map((entry) => [entry.pid, entry]));

    for (const processInfo of processes) {
      const entry = byPid.get(processInfo.pid);
      if (
        !entry ||
        entry.type !== this.type ||
        !entry.sessionFilePath ||
        !fs.existsSync(entry.sessionFilePath)
      ) {
        fallback.push(processInfo);
        continue;
      }

      matches.push({ process: processInfo, filePath: entry.sessionFilePath });
    }

    const mapped = this.mapSessionFileMatches(matches);
    return { agents: mapped.agents, fallback: [...fallback, ...mapped.fallback] };
  }

  private mapTrackerMatches(
    processes: ProcessInfo[],
  ): MappedAgentResult & { ephemeral: ProcessInfo[] } {
    const { matches, fallback, ephemeral } = this.createTracker().match(processes);
    const mapped = this.mapSessionFileMatches(matches);
    return { agents: mapped.agents, fallback: [...fallback, ...mapped.fallback], ephemeral };
  }

  private mapLegacyMatches(
    matches: Array<{ process: ProcessInfo; session: { filePath: string } }>,
  ): MappedAgentResult {
    return this.mapSessionFileMatches(
      matches.map((match) => ({ process: match.process, filePath: match.session.filePath })),
    );
  }

  private mapSessionFileMatches(matches: SessionFileMatch[]): MappedAgentResult {
    const agents: AgentInfo[] = [];
    const fallback: ProcessInfo[] = [];

    for (const match of matches) {
      const session = this.parser.readSessionIncremental(match.filePath, match.process.cwd);
      if (session) {
        agents.push(this.mapper.mapSessionToAgent(session, match.process, match.filePath));
      } else {
        fallback.push(match.process);
      }
    }

    return { agents, fallback };
  }

  private findUnmatchedProcesses(processes: ProcessInfo[], agents: AgentInfo[]): ProcessInfo[] {
    const matchedPids = new Set(agents.map((agent) => agent.pid));
    return processes.filter((processInfo) => !matchedPids.has(processInfo.pid));
  }

  private isPiExecutable(command: string): boolean {
    for (const token of command.trim().split(/\s+/)) {
      const base = executableBasename(token);
      if (base === "pi" || base === "pi.exe" || base === "pi.js") return true;
    }
    return false;
  }
}
