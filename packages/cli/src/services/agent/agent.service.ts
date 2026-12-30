import { DaemonRpcError, type AgentLookupResult } from "@ai-devkit/daemon-client";
import { createDaemonEntryRegistry } from "../../util/agent.js";
import {
  AgentStatus,
  TtyWriter,
  type AgentAdapter,
  type AgentInfo,
  type AgentManager,
  type AgentRegistry,
  type TerminalFocusManager,
  type TerminalLocation,
  type AgentType,
  type ConversationMessage,
  type InteractiveAgentRuntime,
  AgentTerminalNotFoundError,
  sendAgentPrompt,
} from "@ai-devkit/agent-manager";
import { parseMilliseconds, sleep } from "../../util/time.js";
import { ui } from "../../util/terminal-ui.js";
import type { AgentGroup } from "./agent-group.service.js";
import { reportAgentResolution, resolveAgentByName } from "./resolve-agent.service.js";

export interface AgentSendWaitTarget {
  id: string;
  name: string;
  type: AgentType;
  pid: number;
  sessionId: string;
  sessionFilePath: string;
}

export interface AgentSendWaitOptions {
  pollIntervalMs: number;
  maxWaitMs: number;
  timeoutLabel?: string;
  emptyWaitingGraceMs?: number;
  /** Override for tests; defaults to {@link AGENT_SEND_WAIT_SESSION_FILE_GRACE_MS}. */
  sessionAttributionGraceMs?: number;
}

export interface AgentSendWaitResult {
  agentName: string;
  agentType: AgentType;
  pid: number;
  sessionId: string;
  sessionFilePath: string;
  messages: ConversationMessage[];
  finalStatus: AgentStatus;
  elapsedMs: number;
}

export interface WaitForAgentResponseParams {
  manager: Pick<AgentManager, "listAgents">;
  adapter: Pick<AgentAdapter, "getConversation">;
  target: AgentSendWaitTarget;
  initialMessageCount: number;
  /**
   * False while the agent is still on a pid-* placeholder or had no session ref at send time.
   * Defaults to true so harnesses with a stable session file keep the ~1s empty-wait behavior.
   */
  ownSessionConfirmedAtWaitStart?: boolean;
  /** Transcript length before the prompt was sent; empty completion waits until this grows. */
  transcriptLengthBeforeSend: number;
  /** Session file used when {@link transcriptLengthBeforeSend} was captured. */
  transcriptSessionFilePath: string;
  options: AgentSendWaitOptions;
  onAssistantMessage: (message: ConversationMessage) => void;
  onStatus?: (message: string) => void;
}

/** True when `transcriptLengthBeforeSend` applies to reads from `sessionFilePathAtRead`. */
export function transcriptLengthAppliesToSession(
  transcriptSessionFilePath: string,
  sessionFilePathAtRead: string,
): boolean {
  return (
    transcriptSessionFilePath !== "" &&
    sessionFilePathAtRead !== "" &&
    transcriptSessionFilePath === sessionFilePathAtRead
  );
}

/** True when the transcript grew after the send call (new turn row landed). */
export function waitPromptVisibleInTranscript(
  transcriptLength: number,
  transcriptLengthBeforeSend: number,
  transcriptSessionFilePath: string,
  sessionFilePathAtRead: string,
): boolean {
  if (!transcriptLengthAppliesToSession(transcriptSessionFilePath, sessionFilePathAtRead)) {
    return transcriptLength > 0;
  }
  return transcriptLength > transcriptLengthBeforeSend;
}

export function initialMessageCountForWait(
  conversation: ConversationMessage[],
  transcriptLengthBeforeSend: number,
  transcriptSessionFilePath: string,
  sessionPathAtWait: string,
): number {
  const baseline = conversationBaselineForWait(conversation);
  if (!transcriptLengthAppliesToSession(transcriptSessionFilePath, sessionPathAtWait)) {
    return baseline;
  }
  return Math.max(baseline, transcriptLengthBeforeSend);
}

export function ownSessionConfirmedAtWaitStart(
  agent: Pick<AgentInfo, "type" | "status" | "sessionId" | "sessionFilePath">,
  sessionPathAtWait: string,
): boolean {
  const pathBefore = agent.sessionFilePath ?? "";
  if (!pathBefore || agent.sessionId.startsWith("pid-")) {
    return false;
  }
  if (pathBefore !== sessionPathAtWait) {
    return false;
  }
  if (
    agent.type === "opencode" &&
    ![AgentStatus.WAITING, AgentStatus.IDLE].includes(agent.status)
  ) {
    return false;
  }
  return true;
}

export interface SendReporter {
  info(message: string): void;
  warning(message: string): void;
  success(message: string): void;
  error(message: string): void;
}

interface GroupTarget {
  member: string;
  agent: AgentInfo;
  entry: AgentLookupResult;
}

export interface SendToAgentOptions {
  id: string;
  prompt: string;
  manager: Pick<AgentManager, "listAgents" | "resolveAgent" | "getAdapter">;
  focusManager: Pick<TerminalFocusManager, "findTerminal">;
  registry?: Pick<AgentRegistry, "lookup">;
  /**
   * Called with the resolved agent's full name before sending; a returned
   * registry overrides `registry` for this send. Throw to refuse the send.
   */
  resolveRegistry?: (agentName: string) => Promise<Pick<AgentRegistry, "lookup"> | undefined>;
  runtime?: InteractiveAgentRuntime;
  wait?: boolean;
  timeout?: string;
  json?: boolean;
  reporter?: SendReporter;
  writer?: typeof TtyWriter.send;
  writeWaitStatus?: (message: string) => void;
  writeAssistantMessage?: (message: ConversationMessage) => void;
  writeJson?: (value: object) => void;
}

export interface SendToAgentGroupOptions {
  group: AgentGroup;
  prompt: string;
  lookupAgent: (name: string) => Promise<AgentLookupResult>;
  focusManager: Pick<TerminalFocusManager, "findTerminal">;
  reporter?: SendReporter;
  writer?: typeof TtyWriter.send;
}

export function assertSendTargetOptions(options: {
  id?: string;
  group?: string;
  wait?: boolean;
  timeout?: string;
  json?: boolean;
}): void {
  const targetCount = Number(Boolean(options.id)) + Number(Boolean(options.group));
  if (targetCount !== 1) {
    throw new Error("Use exactly one of --id or --group.");
  }
  if (options.group && options.wait) {
    throw new Error("Use --wait only with --id; group wait mode is not supported.");
  }
  if (options.group && options.timeout !== undefined) {
    throw new Error("Use --timeout only with --id --wait; group wait mode is not supported.");
  }
  if (options.group && options.json) {
    throw new Error("Use --json only with --id --wait; group JSON output is not supported.");
  }
  if (options.timeout !== undefined && !options.wait) {
    throw new Error("Use --timeout only with --wait.");
  }
  if (options.timeout !== undefined) {
    parseSendWaitTimeout(options.timeout);
  }
}

function findSameAgent(target: AgentSendWaitTarget, agents: AgentInfo[]): AgentInfo | undefined {
  return (
    agents.find((agent) => agent.pid === target.pid) ??
    agents.find((agent) => agent.sessionId === target.sessionId && agent.type === target.type)
  );
}

/** Index after the last user message so --wait does not replay earlier turns. */
export function conversationBaselineForWait(conversation: ConversationMessage[]): number {
  for (let index = conversation.length - 1; index >= 0; index -= 1) {
    if (conversation[index].role === "user") {
      return index + 1;
    }
  }
  return 0;
}

function readNewAssistantMessages(
  adapter: Pick<AgentAdapter, "getConversation">,
  sessionFilePath: string,
  lastSeenCount: number,
): { messages: ConversationMessage[]; nextSeenCount: number; conversation: ConversationMessage[] } {
  const conversation = adapter.getConversation(sessionFilePath, { verbose: false });
  const newMessages = conversation.slice(lastSeenCount);
  const assistantMessages = newMessages.filter(
    (message) => message.role === "assistant" && Boolean(message.content),
  );

  return {
    messages: assistantMessages,
    nextSeenCount: conversation.length,
    conversation,
  };
}

export async function waitForAgentResponse(
  params: WaitForAgentResponseParams,
): Promise<AgentSendWaitResult> {
  const { manager, adapter, target, initialMessageCount, options, onAssistantMessage, onStatus } =
    params;
  const startedAt = Date.now();
  const ownSessionConfirmedAtWaitStart = params.ownSessionConfirmedAtWaitStart ?? true;
  const transcriptLengthBeforeSend = params.transcriptLengthBeforeSend;
  let lastSeenCount = initialMessageCount;
  let emptyWaitingSince: number | null = null;
  const messages: ConversationMessage[] = [];
  const emptyWaitingGraceMs = options.emptyWaitingGraceMs ?? AGENT_SEND_WAIT_EMPTY_WAITING_GRACE_MS;
  const sessionAttributionGraceMs =
    options.sessionAttributionGraceMs ?? AGENT_SEND_WAIT_SESSION_FILE_GRACE_MS;
  let sessionFilePath = target.sessionFilePath;
  let sessionId = target.sessionId;

  while (Date.now() - startedAt < options.maxWaitMs) {
    let transcriptReadSucceeded = false;
    let latestConversation: ConversationMessage[] = [];
    try {
      const read = readNewAssistantMessages(adapter, sessionFilePath, lastSeenCount);
      lastSeenCount = read.nextSeenCount;
      latestConversation = read.conversation;
      transcriptReadSucceeded = true;

      for (const message of read.messages) {
        messages.push(message);
        onAssistantMessage(message);
      }
    } catch {
      // Transcript files can be observed mid-write. Treat read failures as
      // transient while the status loop still has time to prove completion.
    }

    const agents = await manager.listAgents();
    const agent = findSameAgent(target, agents);
    if (!agent) {
      throw new Error(`Agent "${target.name}" is no longer running.`);
    }

    if (agent.sessionFilePath && agent.sessionFilePath !== sessionFilePath) {
      sessionFilePath = agent.sessionFilePath;
      sessionId = agent.sessionId;
      const switched = adapter.getConversation(sessionFilePath, { verbose: false });
      lastSeenCount = conversationBaselineForWait(switched);
      emptyWaitingSince = null;
      latestConversation = switched;
    }

    const hasAssistantOutput = messages.length > 0;
    const canCompleteOnStatus =
      agent.status === AgentStatus.WAITING ||
      (agent.status === AgentStatus.IDLE && hasAssistantOutput);

    if (canCompleteOnStatus && transcriptReadSucceeded) {
      if (messages.length > 0) {
        return {
          agentName: target.name,
          agentType: target.type,
          pid: target.pid,
          sessionId,
          sessionFilePath,
          messages,
          finalStatus: agent.status,
          elapsedMs: Date.now() - startedAt,
        };
      }

      const promptVisible = waitPromptVisibleInTranscript(
        latestConversation.length,
        transcriptLengthBeforeSend,
        params.transcriptSessionFilePath,
        sessionFilePath,
      );
      if (
        !promptVisible &&
        !ownSessionConfirmedAtWaitStart &&
        Date.now() - startedAt < sessionAttributionGraceMs
      ) {
        emptyWaitingSince = null;
        const elapsedMs = Date.now() - startedAt;
        const remainingMs = options.maxWaitMs - elapsedMs;
        await sleep(Math.min(options.pollIntervalMs, remainingMs));
        continue;
      }

      emptyWaitingSince ??= Date.now();
      if (Date.now() - emptyWaitingSince < emptyWaitingGraceMs) {
        const elapsedMs = Date.now() - startedAt;
        const remainingMs = options.maxWaitMs - elapsedMs;
        await sleep(Math.min(options.pollIntervalMs, remainingMs, emptyWaitingGraceMs));
        continue;
      }

      onStatus?.(`Agent "${target.name}" returned to waiting without assistant output.`);
      return {
        agentName: target.name,
        agentType: target.type,
        pid: target.pid,
        sessionId,
        sessionFilePath,
        messages,
        finalStatus: agent.status,
        elapsedMs: Date.now() - startedAt,
      };
    }

    const elapsedMs = Date.now() - startedAt;
    const remainingMs = options.maxWaitMs - elapsedMs;
    await sleep(Math.min(options.pollIntervalMs, remainingMs));
  }

  throw new Error(
    `Timed out waiting for agent "${target.name}" after ${options.timeoutLabel ?? `${options.maxWaitMs}ms`}.`,
  );
}

export async function sendToAgent({
  id,
  prompt,
  manager,
  focusManager,
  registry,
  resolveRegistry,
  runtime,
  wait = false,
  timeout,
  json = false,
  reporter = ui,
  writer = TtyWriter.send,
  writeWaitStatus = (message) => process.stderr.write(`${message}\n`),
  writeAssistantMessage = (message) => process.stdout.write(`${message.content}\n`),
  writeJson = (value) => console.log(JSON.stringify(value, null, 2)),
}: SendToAgentOptions): Promise<void> {
  const waitTimeout = parseSendWaitTimeout(timeout);
  const resolution = await resolveAgentByName(manager, id);
  if (resolution.kind !== "resolved") {
    reportAgentResolution(
      resolution,
      id,
      { error: reporter.error, info: reporter.info, text: reporter.info },
      (agent) => `${agent.name} (${formatStatus(agent.status)})`,
    );
    return;
  }

  const agent = resolution.agent;
  const sendRegistry = (await resolveRegistry?.(agent.name)) ?? registry;
  if (![AgentStatus.WAITING, AgentStatus.IDLE].includes(agent.status)) {
    const warning = `Agent "${agent.name}" is not waiting for input (status: ${agent.status}). Sending anyway.`;
    if (wait) {
      writeWaitStatus(warning);
    } else {
      reporter.warning(warning);
    }
  }

  const waitPrep = wait ? prepareWaitMode(manager, agent) : undefined;
  const transcriptSessionFilePath = agent.sessionFilePath ?? waitPrep?.sessionFilePath ?? "";
  const transcriptLengthBeforeSend =
    wait && transcriptSessionFilePath
      ? waitPrep!.adapter.getConversation(transcriptSessionFilePath, { verbose: false }).length
      : 0;
  const sendFailed = await sendAgentPrompt(agent, prompt, {
    registry: sendRegistry,
    runtime,
    focusManager,
    writer,
  })
    .then(() => false)
    .catch((error) => {
      if (error instanceof AgentTerminalNotFoundError) {
        if (wait) {
          throw error;
        }
        reporter.error(error.message);
        return true;
      }
      throw error;
    });
  if (sendFailed) return;

  if (!wait) {
    reporter.success(`Sent message to ${agent.name}.`);
    return;
  }

  if (!waitPrep) {
    throw new Error("Wait mode was not prepared.");
  }

  const agentsAfterSend = await manager.listAgents();
  const agentAfterSend =
    findSameAgent(
      {
        id,
        name: agent.name,
        type: agent.type,
        pid: agent.pid,
        sessionId: agent.sessionId,
        sessionFilePath: agent.sessionFilePath ?? "",
      },
      agentsAfterSend,
    ) ?? agent;

  // A freshly started agent may not have written its session file yet — it
  // only materializes once the harness writes its first entry. Poll for it
  // (bounded by --timeout or a short default grace) so the send we just made
  // is what triggers the file to appear.
  const sessionFilePath =
    agentAfterSend.sessionFilePath ??
    waitPrep.sessionFilePath ??
    (await waitForSessionFile(manager, agentAfterSend, {
      pollIntervalMs: AGENT_SEND_WAIT_SESSION_FILE_POLL_INTERVAL_MS,
      maxWaitMs: Math.min(waitTimeout.maxWaitMs, AGENT_SEND_WAIT_SESSION_FILE_GRACE_MS),
      onStatus: writeWaitStatus,
    }));
  const conversationAtWait = waitPrep.adapter.getConversation(sessionFilePath, {
    verbose: false,
  });
  const initialMessageCount = initialMessageCountForWait(
    conversationAtWait,
    transcriptLengthBeforeSend,
    transcriptSessionFilePath,
    sessionFilePath,
  );

  const waitResult = await waitForAgentResponse({
    manager,
    adapter: waitPrep.adapter,
    target: {
      id,
      name: agentAfterSend.name,
      type: agentAfterSend.type,
      pid: agentAfterSend.pid,
      sessionId: agentAfterSend.sessionId,
      sessionFilePath,
    },
    initialMessageCount,
    transcriptLengthBeforeSend,
    transcriptSessionFilePath,
    ownSessionConfirmedAtWaitStart: ownSessionConfirmedAtWaitStart(agent, sessionFilePath),
    options: {
      pollIntervalMs: AGENT_SEND_WAIT_POLL_INTERVAL_MS,
      maxWaitMs: waitTimeout.maxWaitMs,
      timeoutLabel: waitTimeout.label,
    },
    onAssistantMessage: (message) => {
      if (!json) writeAssistantMessage(message);
    },
    onStatus: writeWaitStatus,
  });

  if (json) {
    writeJson(toAgentSendWaitJson(waitResult, agent, prompt, id));
  }
}

export async function sendToAgentGroup({
  group,
  prompt,
  lookupAgent,
  focusManager,
  reporter = ui,
  writer = TtyWriter.send,
}: SendToAgentGroupOptions): Promise<void> {
  if (group.members.length === 0) throw new Error(`Agent group "${group.name}" has no members.`);
  const targets: GroupTarget[] = [];
  const errors: string[] = [];
  for (const member of group.members) {
    try {
      const entry = await lookupAgent(member);
      if (!entry.alive) {
        errors.push(
          `  - ${member}: Agent "${entry.name}" is registered but no longer running; not sending.`,
        );
        continue;
      }
      targets.push({
        member,
        entry,
        agent: {
          name: entry.name,
          pid: entry.pid,
          type: entry.type as AgentType,
          status: AgentStatus.UNKNOWN,
          summary: "",
          projectPath: entry.cwd,
          sessionId: "",
          lastActive: new Date(),
        },
      });
    } catch (error) {
      if (error instanceof DaemonRpcError && error.code === "not_found") {
        errors.push(`  - ${member}: ${error.message}`);
        continue;
      }
      if (error instanceof Error && error.message.startsWith("unknown method")) {
        throw new Error("Upgrade and restart devkitd to use agent groups.");
      }
      throw error;
    }
  }
  if (errors.length) {
    reportResolutionErrors(group.name, errors, reporter);
    process.exitCode = 1;
    return;
  }
  await deliverGroupMessage({
    groupName: group.name,
    targets: dedupeTargets(targets, reporter),
    prompt,
    focusManager,
    reporter,
    writer,
  });
}

function parseSendWaitTimeout(value: string | undefined): { maxWaitMs: number; label?: string } {
  try {
    const parsed = parseMilliseconds(value, AGENT_SEND_WAIT_MAX_WAIT_MS);
    return { maxWaitMs: parsed.milliseconds, label: parsed.label };
  } catch (error) {
    throw new Error(`Invalid --timeout. ${(error as Error).message} Example: 30000.`);
  }
}

function prepareWaitMode(
  manager: Pick<AgentManager, "getAdapter">,
  agent: AgentInfo,
): {
  adapter: AgentAdapter;
  sessionFilePath?: string;
  initialMessageCount?: number;
} {
  const adapter = manager.getAdapter(agent.type);
  if (!adapter) {
    throw new Error(`Unsupported agent type: ${agent.type}`);
  }

  if (!agent.sessionFilePath) {
    return { adapter };
  }

  return {
    adapter,
    sessionFilePath: agent.sessionFilePath,
    initialMessageCount: adapter.getConversation(agent.sessionFilePath, { verbose: false }).length,
  };
}

async function waitForSessionFile(
  manager: Pick<AgentManager, "listAgents">,
  agent: AgentInfo,
  options: {
    pollIntervalMs: number;
    maxWaitMs: number;
    onStatus?: (message: string) => void;
  },
): Promise<string> {
  if (agent.sessionFilePath) {
    return agent.sessionFilePath;
  }

  options.onStatus?.(`Waiting for agent "${agent.name}" to create its session file...`);
  const startedAt = Date.now();
  const target: AgentSendWaitTarget = {
    id: agent.name,
    name: agent.name,
    type: agent.type,
    pid: agent.pid,
    sessionId: agent.sessionId,
    sessionFilePath: "",
  };

  while (Date.now() - startedAt < options.maxWaitMs) {
    const agents = await manager.listAgents();
    const current = findSameAgent(target, agents);
    if (!current) {
      throw new Error(
        `Agent "${agent.name}" exited before creating a session file; cannot wait for response.`,
      );
    }
    if (current.sessionFilePath) {
      return current.sessionFilePath;
    }

    const remainingMs = options.maxWaitMs - (Date.now() - startedAt);
    await sleep(Math.min(options.pollIntervalMs, remainingMs));
  }

  throw new Error(
    `Agent "${agent.name}" did not create a session file within ${options.maxWaitMs}ms; cannot wait for response.`,
  );
}

function toAgentSendWaitJson(
  result: AgentSendWaitResult,
  agent: AgentInfo,
  prompt: string,
  targetId: string,
): object {
  return {
    target: {
      id: targetId,
      name: agent.name,
      type: agent.type,
      pid: agent.pid,
      status: agent.status,
      summary: agent.summary,
      projectPath: agent.projectPath,
      sessionId: agent.sessionId,
      sessionFilePath: result.sessionFilePath,
      lastActive: agent.lastActive,
    },
    prompt,
    responseMessages: result.messages,
    elapsedMs: result.elapsedMs,
    finalStatus: result.finalStatus,
  };
}

function formatStatus(status: AgentStatus): string {
  const label =
    {
      [AgentStatus.RUNNING]: "run",
      [AgentStatus.WAITING]: "wait",
      [AgentStatus.IDLE]: "idle",
      [AgentStatus.UNKNOWN]: "unknown",
    }[status] ?? "unknown";
  return `${statusEmoji(status)} ${label}`;
}

function statusEmoji(status: AgentStatus): string {
  return (
    {
      [AgentStatus.RUNNING]: "\u{1F7E2}",
      [AgentStatus.WAITING]: "\u{1F7E1}",
      [AgentStatus.IDLE]: "\u{26AA}",
      [AgentStatus.UNKNOWN]: "\u{2753}",
    }[status] ?? "\u{2753}"
  );
}

function reportResolutionErrors(groupName: string, errors: string[], reporter: SendReporter): void {
  reporter.error(`Cannot send to group "${groupName}" because some members could not be resolved.`);
  for (const error of errors) {
    reporter.error(error);
  }
}

function dedupeTargets(targets: GroupTarget[], reporter: SendReporter): GroupTarget[] {
  const uniqueTargets: GroupTarget[] = [];
  const seen = new Set<string>();

  for (const target of targets) {
    const key = targetKey(target.agent);
    if (seen.has(key)) {
      reporter.info(
        `Skipped duplicate target "${target.agent.name}" from group member "${target.member}".`,
      );
      continue;
    }
    seen.add(key);
    uniqueTargets.push(target);
  }

  return uniqueTargets;
}

async function deliverGroupMessage(options: {
  groupName: string;
  targets: GroupTarget[];
  prompt: string;
  focusManager: Pick<TerminalFocusManager, "findTerminal">;
  reporter: SendReporter;
  writer: (location: TerminalLocation, message: string) => Promise<void>;
}): Promise<void> {
  let successCount = 0;
  let failureCount = 0;

  for (const { agent, entry } of options.targets) {
    try {
      await sendAgentPrompt(agent, options.prompt, {
        registry: createDaemonEntryRegistry(entry),
        focusManager: options.focusManager,
        writer: options.writer,
      });
      successCount += 1;
      options.reporter.success(`Sent message to ${agent.name}.`);
    } catch (error) {
      failureCount += 1;
      options.reporter.error(`Failed to send to ${agent.name}: ${(error as Error).message}`);
    }
  }

  reportDeliverySummary(options.groupName, successCount, failureCount, options.reporter);
}

function reportDeliverySummary(
  groupName: string,
  successCount: number,
  failureCount: number,
  reporter: SendReporter,
): void {
  if (failureCount > 0) {
    reporter.error(
      `Sent message to ${successCount} agent(s), failed for ${failureCount} agent(s) in group "${groupName}".`,
    );
    process.exitCode = 1;
    return;
  }

  reporter.success(`Sent message to ${successCount} agent(s) in group "${groupName}".`);
}

function targetKey(agent: AgentInfo): string {
  return agent.pid ? `pid:${agent.pid}` : `name:${agent.name}`;
}

const AGENT_SEND_WAIT_POLL_INTERVAL_MS = 2000;
const AGENT_SEND_WAIT_MAX_WAIT_MS = 10 * 60 * 1000;
const AGENT_SEND_WAIT_EMPTY_WAITING_GRACE_MS = 1000;
export const AGENT_SEND_WAIT_SESSION_FILE_GRACE_MS = 30_000;
const AGENT_SEND_WAIT_SESSION_FILE_POLL_INTERVAL_MS = 500;
