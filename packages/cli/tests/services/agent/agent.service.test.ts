import {
  AgentStatus,
  type AgentInfo,
  type AgentType,
  type ConversationMessage,
} from "@ai-devkit/agent-manager";
import { DaemonRpcError } from "@ai-devkit/daemon-client";
import {
  conversationBaselineForWait,
  waitPromptVisibleInTranscript,
  initialMessageCountForWait,
  ownSessionConfirmedAtWaitStart,
  waitForAgentResponse,
  assertSendTargetOptions,
  sendToAgentGroup,
} from "../../../src/services/agent/agent.service.js";

function makeAgent(overrides: Partial<AgentInfo> = {}): AgentInfo {
  return {
    name: "repo-a",
    type: "claude",
    status: AgentStatus.RUNNING,
    summary: "Working",
    pid: 10,
    projectPath: "/repo",
    sessionId: "session-1",
    sessionFilePath: "/tmp/session.jsonl",
    lastActive: new Date("2026-05-14T00:00:00.000Z"),
    ...overrides,
  };
}

function makeMessage(overrides: Partial<ConversationMessage> = {}): ConversationMessage {
  return {
    role: "assistant",
    content: "response",
    timestamp: "2026-05-14T00:00:01.000Z",
    ...overrides,
  };
}

describe("conversationBaselineForWait", () => {
  it("returns zero when there is no user message", () => {
    expect(conversationBaselineForWait([makeMessage({ role: "assistant", content: "old" })])).toBe(
      0,
    );
  });

  it("returns index after the last user message", () => {
    const conversation = [
      makeMessage({ role: "user", content: "old prompt" }),
      makeMessage({ role: "assistant", content: "old reply" }),
      makeMessage({ role: "user", content: "new prompt" }),
    ];
    expect(conversationBaselineForWait(conversation)).toBe(3);
  });
});

describe("waitForAgentResponse", () => {
  it("emits only new non-empty assistant messages and stops when the same agent is waiting", async () => {
    const running = makeAgent({ status: AgentStatus.RUNNING });
    const waiting = makeAgent({ status: AgentStatus.WAITING });
    const conversation = [
      makeMessage({ role: "user", content: "historical prompt" }),
      makeMessage({ role: "assistant", content: "historical response" }),
      makeMessage({ role: "user", content: "new prompt" }),
      makeMessage({ role: "assistant", content: "" }),
      makeMessage({ role: "system", content: "system note" }),
      makeMessage({ role: "assistant", content: "new response" }),
    ];
    const manager = {
      listAgents: vi
        .fn<() => Promise<AgentInfo[]>>()
        .mockResolvedValueOnce([running])
        .mockResolvedValueOnce([waiting]),
    };
    const adapter = {
      getConversation: vi.fn<() => ConversationMessage[]>().mockReturnValue(conversation),
    };
    const emitted: ConversationMessage[] = [];

    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "claude",
        pid: 10,
        sessionId: "session-1",
        sessionFilePath: "/tmp/session.jsonl",
      },
      initialMessageCount: 2,
      transcriptLengthBeforeSend: 0,
      transcriptSessionFilePath: "/tmp/session.jsonl",

      options: { pollIntervalMs: 0, maxWaitMs: 1000 },
      onAssistantMessage: (message) => emitted.push(message),
    });

    expect(emitted.map((message) => message.content)).toEqual(["new response"]);
    expect(result.finalStatus).toBe(AgentStatus.WAITING);
    expect(result.messages.map((message) => message.content)).toEqual(["new response"]);
  });

  it("fails when the target agent disappears while waiting", async () => {
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([]),
    };
    const adapter = {
      getConversation: vi.fn<() => ConversationMessage[]>().mockReturnValue([]),
    };

    await expect(
      waitForAgentResponse({
        manager,
        adapter,
        target: {
          id: "repo-a",
          name: "repo-a",
          type: "claude",
          pid: 10,
          sessionId: "session-1",
          sessionFilePath: "/tmp/session.jsonl",
        },
        initialMessageCount: 0,
        transcriptLengthBeforeSend: 0,
        transcriptSessionFilePath: "/tmp/session.jsonl",

        options: { pollIntervalMs: 0, maxWaitMs: 1000 },
        onAssistantMessage: vi.fn(),
      }),
    ).rejects.toThrow('Agent "repo-a" is no longer running.');
  });

  it("tracks the same target by session id when pid is not matched", async () => {
    const waiting = makeAgent({
      pid: 99,
      sessionId: "session-1",
      status: AgentStatus.WAITING,
    });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([waiting]),
    };
    const adapter = {
      getConversation: vi
        .fn<() => ConversationMessage[]>()
        .mockReturnValue([makeMessage({ role: "assistant", content: "session response" })]),
    };
    const emitted: ConversationMessage[] = [];

    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "claude",
        pid: 10,
        sessionId: "session-1",
        sessionFilePath: "/tmp/session.jsonl",
      },
      initialMessageCount: 0,
      transcriptLengthBeforeSend: 0,
      transcriptSessionFilePath: "/tmp/session.jsonl",

      options: { pollIntervalMs: 0, maxWaitMs: 1000 },
      onAssistantMessage: (message) => emitted.push(message),
    });

    expect(result.finalStatus).toBe(AgentStatus.WAITING);
    expect(emitted.map((message) => message.content)).toEqual(["session response"]);
  });

  it("continues after transient transcript read errors", async () => {
    const running = makeAgent({ status: AgentStatus.RUNNING });
    const waiting = makeAgent({ status: AgentStatus.WAITING });
    const manager = {
      listAgents: vi
        .fn<() => Promise<AgentInfo[]>>()
        .mockResolvedValueOnce([running])
        .mockResolvedValueOnce([waiting]),
    };
    const adapter = {
      getConversation: vi
        .fn<() => ConversationMessage[]>()
        .mockImplementationOnce(() => {
          throw new Error("partial write");
        })
        .mockReturnValueOnce([makeMessage({ role: "assistant", content: "ok" })]),
    };
    const emitted: ConversationMessage[] = [];

    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "claude",
        pid: 10,
        sessionId: "session-1",
        sessionFilePath: "/tmp/session.jsonl",
      },
      initialMessageCount: 0,
      transcriptLengthBeforeSend: 0,
      transcriptSessionFilePath: "/tmp/session.jsonl",

      options: { pollIntervalMs: 0, maxWaitMs: 1000 },
      onAssistantMessage: (message) => emitted.push(message),
    });

    expect(result.finalStatus).toBe(AgentStatus.WAITING);
    expect(emitted.map((message) => message.content)).toEqual(["ok"]);
  });

  it("does not finish on waiting status until transcript read succeeds", async () => {
    const waiting = makeAgent({ status: AgentStatus.WAITING });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([waiting]),
    };
    const adapter = {
      getConversation: vi
        .fn<() => ConversationMessage[]>()
        .mockImplementationOnce(() => {
          throw new Error("partial write");
        })
        .mockReturnValueOnce([makeMessage({ role: "assistant", content: "final response" })]),
    };
    const emitted: ConversationMessage[] = [];

    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "claude",
        pid: 10,
        sessionId: "session-1",
        sessionFilePath: "/tmp/session.jsonl",
      },
      initialMessageCount: 0,
      transcriptLengthBeforeSend: 0,
      transcriptSessionFilePath: "/tmp/session.jsonl",

      options: { pollIntervalMs: 0, maxWaitMs: 1000 },
      onAssistantMessage: (message) => emitted.push(message),
    });

    expect(adapter.getConversation).toHaveBeenCalledTimes(2);
    expect(result.finalStatus).toBe(AgentStatus.WAITING);
    expect(emitted.map((message) => message.content)).toEqual(["final response"]);
  });

  it("stops when the agent becomes idle after assistant output", async () => {
    const idle = makeAgent({ status: AgentStatus.IDLE });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([idle]),
    };
    const adapter = {
      getConversation: vi
        .fn<() => ConversationMessage[]>()
        .mockReturnValue([makeMessage({ role: "assistant", content: "idle response" })]),
    };
    const emitted: ConversationMessage[] = [];

    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "claude",
        pid: 10,
        sessionId: "session-1",
        sessionFilePath: "/tmp/session.jsonl",
      },
      initialMessageCount: 0,
      transcriptLengthBeforeSend: 0,
      transcriptSessionFilePath: "/tmp/session.jsonl",

      options: { pollIntervalMs: 1, maxWaitMs: 10 },
      onAssistantMessage: (message) => emitted.push(message),
    });

    expect(result.finalStatus as AgentStatus).toBe(AgentStatus.IDLE);
    expect(emitted.map((message) => message.content)).toEqual(["idle response"]);
  });

  it("does not stop on idle status before assistant output", async () => {
    const idle = makeAgent({ status: AgentStatus.IDLE });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([idle]),
    };
    const adapter = {
      getConversation: vi
        .fn<() => ConversationMessage[]>()
        .mockReturnValue([makeMessage({ role: "user", content: "new prompt" })]),
    };

    await expect(
      waitForAgentResponse({
        manager,
        adapter,
        target: {
          id: "repo-a",
          name: "repo-a",
          type: "claude",
          pid: 10,
          sessionId: "session-1",
          sessionFilePath: "/tmp/session.jsonl",
        },
        initialMessageCount: 0,
        transcriptLengthBeforeSend: 0,
        transcriptSessionFilePath: "/tmp/session.jsonl",

        options: { pollIntervalMs: 1, maxWaitMs: 5 },
        onAssistantMessage: vi.fn(),
      }),
    ).rejects.toThrow('Timed out waiting for agent "repo-a" after 5ms.');
  });

  it("reports status when the agent finishes without assistant text", async () => {
    const waiting = makeAgent({ status: AgentStatus.WAITING });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([waiting]),
    };
    const adapter = {
      getConversation: vi
        .fn<() => ConversationMessage[]>()
        .mockReturnValue([
          makeMessage({ role: "user", content: "new prompt" }),
          makeMessage({ role: "assistant", content: "done" }),
        ]),
    };
    const onStatus = vi.fn<(message: string) => void>();

    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "claude",
        pid: 10,
        sessionId: "session-1",
        sessionFilePath: "/tmp/session.jsonl",
      },
      initialMessageCount: 2,
      transcriptLengthBeforeSend: 1,
      transcriptSessionFilePath: "/tmp/session.jsonl",

      options: { pollIntervalMs: 0, maxWaitMs: 1000, emptyWaitingGraceMs: 0 },
      onAssistantMessage: vi.fn(),
      onStatus,
    });

    expect(result.messages).toEqual([]);
    expect(onStatus).toHaveBeenCalledWith(
      'Agent "repo-a" returned to waiting without assistant output.',
    );
  });

  it("returns the current turn when the transcript was already complete on first read", async () => {
    const waiting = makeAgent({ status: AgentStatus.WAITING });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([waiting]),
    };
    const conversation = [
      makeMessage({ role: "user", content: "Reply with exactly PONG" }),
      makeMessage({ role: "assistant", content: "PONG" }),
    ];
    const adapter = {
      getConversation: vi.fn<() => ConversationMessage[]>().mockReturnValue(conversation),
    };
    const emitted: ConversationMessage[] = [];

    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "claude",
        pid: 10,
        sessionId: "session-1",
        sessionFilePath: "/tmp/opencode.db::ses_new",
      },
      initialMessageCount: conversationBaselineForWait(conversation),
      transcriptLengthBeforeSend: 0,
      transcriptSessionFilePath: "/tmp/opencode.db::ses_new",

      options: { pollIntervalMs: 0, maxWaitMs: 1000 },
      onAssistantMessage: (message) => emitted.push(message),
    });

    expect(emitted.map((message) => message.content)).toEqual(["PONG"]);
    expect(result.messages.map((message) => message.content)).toEqual(["PONG"]);
  });

  it("does not replay assistant output from an earlier turn when the baseline follows the last user", async () => {
    const waiting = makeAgent({ status: AgentStatus.WAITING });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([waiting]),
    };
    const conversation = [
      makeMessage({ role: "user", content: "first prompt" }),
      makeMessage({ role: "assistant", content: "FIRST" }),
      makeMessage({ role: "user", content: "second prompt" }),
      makeMessage({ role: "assistant", content: "SECOND" }),
    ];
    const adapter = {
      getConversation: vi.fn<() => ConversationMessage[]>().mockReturnValue(conversation),
    };
    const emitted: ConversationMessage[] = [];

    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "claude",
        pid: 10,
        sessionId: "session-1",
        sessionFilePath: "/tmp/opencode.db::ses_resumed",
      },
      initialMessageCount: conversationBaselineForWait(conversation),
      transcriptLengthBeforeSend: 0,
      transcriptSessionFilePath: "/tmp/opencode.db::ses_resumed",

      options: { pollIntervalMs: 0, maxWaitMs: 1000 },
      onAssistantMessage: (message) => emitted.push(message),
    });

    expect(emitted.map((message) => message.content)).toEqual(["SECOND"]);
    expect(result.messages.map((message) => message.content)).toEqual(["SECOND"]);
  });

  it("follows an updated session file path while waiting", async () => {
    const running = makeAgent({
      status: AgentStatus.RUNNING,
      sessionFilePath: "/tmp/old.db::ses_old",
      sessionId: "ses_old",
    });
    const waiting = makeAgent({
      status: AgentStatus.WAITING,
      sessionFilePath: "/tmp/new.db::ses_new",
      sessionId: "ses_new",
    });
    const manager = {
      listAgents: vi
        .fn<() => Promise<AgentInfo[]>>()
        .mockResolvedValueOnce([running])
        .mockResolvedValue([waiting]),
    };
    const adapter = {
      getConversation: vi
        .fn<(path: string) => ConversationMessage[]>()
        .mockImplementation((path: string) => {
          if (path.includes("ses_old")) {
            return [makeMessage({ role: "user", content: "prompt" })];
          }
          return [
            makeMessage({ role: "user", content: "prompt" }),
            makeMessage({ role: "assistant", content: "SECOND-REPLY" }),
          ];
        }),
    };
    const emitted: ConversationMessage[] = [];

    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "opencode",
        pid: 10,
        sessionId: "ses_old",
        sessionFilePath: "/tmp/old.db::ses_old",
      },
      initialMessageCount: 1,
      transcriptLengthBeforeSend: 0,
      transcriptSessionFilePath: "/tmp/old.db::ses_old",

      options: { pollIntervalMs: 0, maxWaitMs: 1000 },
      onAssistantMessage: (message) => emitted.push(message),
    });

    expect(emitted.map((message) => message.content)).toEqual(["SECOND-REPLY"]);
    expect(result.sessionFilePath).toContain("ses_new");
  });

  it("does not exit early on a stale idle session while a new session may appear", async () => {
    const waitingStale = makeAgent({
      status: AgentStatus.WAITING,
      sessionFilePath: "/tmp/db::ses_old",
      sessionId: "ses_old",
    });
    const waitingNew = makeAgent({
      status: AgentStatus.WAITING,
      sessionFilePath: "/tmp/db::ses_new",
      sessionId: "ses_new",
    });
    const manager = {
      listAgents: vi
        .fn<() => Promise<AgentInfo[]>>()
        .mockResolvedValueOnce([waitingStale])
        .mockResolvedValueOnce([waitingStale])
        .mockResolvedValue([waitingNew]),
    };
    const adapter = {
      getConversation: vi
        .fn<(path: string) => ConversationMessage[]>()
        .mockImplementation((path: string) => {
          if (path.includes("ses_old")) {
            return [
              makeMessage({ role: "user", content: "old" }),
              makeMessage({ role: "assistant", content: "PONG" }),
            ];
          }
          return [
            makeMessage({ role: "user", content: "new" }),
            makeMessage({ role: "assistant", content: "PONG" }),
          ];
        }),
    };

    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "opencode",
        pid: 10,
        sessionId: "ses_old",
        sessionFilePath: "/tmp/db::ses_old",
      },
      initialMessageCount: 2,
      ownSessionConfirmedAtWaitStart: false,
      transcriptLengthBeforeSend: 0,
      transcriptSessionFilePath: "/tmp/db::ses_old",

      options: { pollIntervalMs: 0, maxWaitMs: 5000 },
      onAssistantMessage: () => {},
    });

    expect(result.sessionFilePath).toContain("ses_new");
    expect(result.messages.at(-1)?.content).toBe("PONG");
  });

  describe("empty wait without hanging until --timeout", () => {
    async function emptyWaitElapsed(params: {
      type: AgentType;
      conversation: ConversationMessage[];
      transcriptLengthBeforeSend: number;
      transcriptSessionFilePath: "/tmp/session.jsonl";
      ownSessionConfirmed?: boolean;
      emptyWaitingGraceMs?: number;
      maxWaitMs?: number;
    }): Promise<number> {
      const waiting = makeAgent({ status: AgentStatus.WAITING, type: params.type });
      const manager = {
        listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([waiting]),
      };
      const adapter = {
        getConversation: vi.fn<() => ConversationMessage[]>().mockReturnValue(params.conversation),
      };
      const started = Date.now();
      await waitForAgentResponse({
        manager,
        adapter,
        target: {
          id: "repo-a",
          name: "repo-a",
          type: params.type,
          pid: 10,
          sessionId: params.type === "opencode" ? "ses_1" : "session-1",
          sessionFilePath: params.type === "opencode" ? "/tmp/db::ses_1" : "/tmp/session.jsonl",
        },
        initialMessageCount: conversationBaselineForWait(params.conversation),
        transcriptLengthBeforeSend: params.transcriptLengthBeforeSend,
        transcriptSessionFilePath:
          params.type === "opencode" ? "/tmp/db::ses_1" : "/tmp/session.jsonl",
        ownSessionConfirmedAtWaitStart: params.ownSessionConfirmed ?? true,
        options: {
          pollIntervalMs: 0,
          maxWaitMs: params.maxWaitMs ?? 30_000,
          emptyWaitingGraceMs: params.emptyWaitingGraceMs ?? 100,
        },
        onAssistantMessage: () => {},
      });
      return Date.now() - started;
    }

    it("returns quickly on Claude when the turn failed with user last (main-like ~1s grace)", async () => {
      const conversation = [
        makeMessage({ role: "user", content: "prior" }),
        makeMessage({ role: "user", content: "new prompt" }),
      ];
      const elapsed = await emptyWaitElapsed({
        type: "claude",
        conversation,
        transcriptLengthBeforeSend: 1,
        transcriptSessionFilePath: "/tmp/session.jsonl",
      });
      expect(elapsed).toBeLessThan(800);
    });

    it("returns quickly on OpenCode for interrupted-style user-last waiting", async () => {
      const conversation = [
        makeMessage({ role: "user", content: "go" }),
        makeMessage({ role: "assistant", content: "PONG" }),
        makeMessage({ role: "user", content: "again" }),
      ];
      const elapsed = await emptyWaitElapsed({
        type: "opencode",
        conversation,
        transcriptLengthBeforeSend: 2,
        transcriptSessionFilePath: "/tmp/session.jsonl",
      });
      expect(elapsed).toBeLessThan(800);
    });

    it("returns quickly when the prompt was never recorded (slash command style)", async () => {
      const conversation = [makeMessage({ role: "assistant", content: "prior reply" })];
      const elapsed = await emptyWaitElapsed({
        type: "claude",
        conversation,
        transcriptLengthBeforeSend: conversation.length,
        transcriptSessionFilePath: "/tmp/session.jsonl",
      });
      expect(elapsed).toBeLessThan(800);
    });

    it("does not spin until maxWait when user is last but the prompt is already visible", async () => {
      const conversation = [makeMessage({ role: "user", content: "new" })];
      const elapsed = await emptyWaitElapsed({
        type: "claude",
        conversation,
        transcriptLengthBeforeSend: 0,
        transcriptSessionFilePath: "/tmp/session.jsonl",
        maxWaitMs: 5000,
      });
      expect(elapsed).toBeLessThan(800);
    });

    it("caps wait for unconfirmed sessions when the prompt has not landed yet", async () => {
      const waiting = makeAgent({
        status: AgentStatus.WAITING,
        sessionId: "pid-10",
        type: "opencode",
        sessionFilePath: "/tmp/db::ses_old",
      });
      const manager = {
        listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([waiting]),
      };
      const adapter = {
        getConversation: vi
          .fn<() => ConversationMessage[]>()
          .mockReturnValue([
            makeMessage({ role: "user", content: "old" }),
            makeMessage({ role: "assistant", content: "done" }),
          ]),
      };
      const started = Date.now();
      await waitForAgentResponse({
        manager,
        adapter,
        target: {
          id: "repo-a",
          name: "repo-a",
          type: "opencode",
          pid: 10,
          sessionId: "pid-10",
          sessionFilePath: "/tmp/db::ses_old",
        },
        initialMessageCount: 2,
        ownSessionConfirmedAtWaitStart: false,
        transcriptLengthBeforeSend: 2,
        transcriptSessionFilePath: "/tmp/db::ses_old",
        options: {
          pollIntervalMs: 10,
          maxWaitMs: 60_000,
          emptyWaitingGraceMs: 30,
          sessionAttributionGraceMs: 120,
        },
        onAssistantMessage: () => {},
      });
      const elapsed = Date.now() - started;
      expect(elapsed).toBeGreaterThan(90);
      expect(elapsed).toBeLessThan(600);
    });

    it("returns quickly after session path switches to a shorter transcript", async () => {
      const waitingOld = makeAgent({
        status: AgentStatus.WAITING,
        sessionFilePath: "/tmp/db::ses_old",
        sessionId: "ses_old",
      });
      const waitingNew = makeAgent({
        status: AgentStatus.WAITING,
        sessionFilePath: "/tmp/db::ses_new",
        sessionId: "ses_new",
      });
      const manager = {
        listAgents: vi
          .fn<() => Promise<AgentInfo[]>>()
          .mockResolvedValueOnce([waitingOld])
          .mockResolvedValue([waitingNew]),
      };
      const adapter = {
        getConversation: vi
          .fn<(path: string) => ConversationMessage[]>()
          .mockImplementation((path: string) => {
            if (path.includes("ses_new")) {
              return [makeMessage({ role: "user", content: "fresh" })];
            }
            return [
              makeMessage({ role: "user", content: "old" }),
              makeMessage({ role: "assistant", content: "done" }),
            ];
          }),
      };
      const started = Date.now();
      const result = await waitForAgentResponse({
        manager,
        adapter,
        target: {
          id: "repo-a",
          name: "repo-a",
          type: "opencode",
          pid: 10,
          sessionId: "ses_old",
          sessionFilePath: "/tmp/db::ses_old",
        },
        initialMessageCount: 2,
        transcriptLengthBeforeSend: 0,
        transcriptSessionFilePath: "/tmp/db::ses_old",
        ownSessionConfirmedAtWaitStart: false,
        options: {
          pollIntervalMs: 0,
          maxWaitMs: 5000,
          emptyWaitingGraceMs: 50,
        },
        onAssistantMessage: () => {},
      });
      expect(result.sessionFilePath).toContain("ses_new");
      expect(Date.now() - started).toBeLessThan(800);
    });

    it("returns quickly for tool-only OpenCode turns with empty assistant text", async () => {
      const conversation = [
        makeMessage({ role: "user", content: "go" }),
        makeMessage({ role: "assistant", content: "" }),
      ];
      const elapsed = await emptyWaitElapsed({
        type: "opencode",
        conversation,
        transcriptLengthBeforeSend: 1,
        transcriptSessionFilePath: "/tmp/session.jsonl",
      });
      expect(elapsed).toBeLessThan(800);
    });
  });

  const sesOld = "/tmp/opencode.db::ses_old";
  const sesNew = "/tmp/opencode.db::ses_new";

  it("treats transcript growth as prompt visibility on the same session only", () => {
    expect(waitPromptVisibleInTranscript(3, 2, sesOld, sesOld)).toBe(true);
    expect(waitPromptVisibleInTranscript(2, 2, sesOld, sesOld)).toBe(false);
    expect(waitPromptVisibleInTranscript(2, 10, sesOld, sesNew)).toBe(true);
    expect(waitPromptVisibleInTranscript(0, 10, sesOld, sesNew)).toBe(false);
  });

  it("does not anchor initialMessageCount to a longer prior session transcript", () => {
    const newSessionConversation = [
      makeMessage({ role: "user", content: "new prompt" }),
      makeMessage({ role: "assistant", content: "NEW-REPLY" }),
    ];
    const count = initialMessageCountForWait(newSessionConversation, 10, sesOld, sesNew);
    expect(count).toBe(1);
    expect(newSessionConversation.slice(count).map((m) => m.content)).toEqual(["NEW-REPLY"]);
  });

  it("reads the reply when wait starts on a new session after send", async () => {
    const waiting = makeAgent({
      status: AgentStatus.WAITING,
      sessionFilePath: sesNew,
      sessionId: "ses_new",
      type: "opencode",
    });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([waiting]),
    };
    const adapter = {
      getConversation: vi
        .fn<(path: string) => ConversationMessage[]>()
        .mockImplementation((path) => {
          if (path.includes("ses_new")) {
            return [
              makeMessage({ role: "user", content: "new prompt" }),
              makeMessage({ role: "assistant", content: "NEW-REPLY" }),
            ];
          }
          return Array.from({ length: 10 }, (_, i) =>
            makeMessage({ role: i % 2 === 0 ? "user" : "assistant", content: `old-${i}` }),
          );
        }),
    };
    const emitted: ConversationMessage[] = [];
    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "new-agent",
        name: "new-agent",
        type: "opencode",
        pid: 99,
        sessionId: "ses_new",
        sessionFilePath: sesNew,
      },
      initialMessageCount: initialMessageCountForWait(
        [
          makeMessage({ role: "user", content: "new prompt" }),
          makeMessage({ role: "assistant", content: "NEW-REPLY" }),
        ],
        10,
        sesOld,
        sesNew,
      ),
      transcriptLengthBeforeSend: 10,
      transcriptSessionFilePath: sesOld,
      ownSessionConfirmedAtWaitStart: false,
      options: { pollIntervalMs: 0, maxWaitMs: 5000 },
      onAssistantMessage: (message) => emitted.push(message),
    });
    expect(emitted.map((m) => m.content)).toEqual(["NEW-REPLY"]);
    expect(result.sessionFilePath).toBe(sesNew);
  });

  it("defers empty completion when opencode borrowed ses_* until a new session appears", async () => {
    const runningBorrowed = makeAgent({
      status: AgentStatus.RUNNING,
      type: "opencode",
      sessionFilePath: sesOld,
      sessionId: "ses_old",
      pid: 99,
    });
    const waitingOnOld = makeAgent({
      status: AgentStatus.WAITING,
      type: "opencode",
      sessionFilePath: sesOld,
      sessionId: "ses_old",
      pid: 99,
    });
    const waitingNew = makeAgent({
      status: AgentStatus.WAITING,
      type: "opencode",
      sessionFilePath: sesNew,
      sessionId: "ses_new",
      pid: 99,
    });
    let polls = 0;
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockImplementation(async () => {
        polls += 1;
        if (polls < 4) {
          return [polls < 2 ? runningBorrowed : waitingOnOld];
        }
        return [waitingNew];
      }),
    };
    const adapter = {
      getConversation: vi
        .fn<(path: string) => ConversationMessage[]>()
        .mockImplementation((path) => {
          if (path.includes("ses_old")) {
            return Array.from({ length: 6 }, (_, i) =>
              makeMessage({ role: "user", content: `old-${i}` }),
            );
          }
          return [
            makeMessage({ role: "user", content: "prompt" }),
            makeMessage({ role: "assistant", content: "LATE-REPLY" }),
          ];
        }),
    };
    const emitted: ConversationMessage[] = [];
    const started = Date.now();
    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "new-agent",
        name: "new-agent",
        type: "opencode",
        pid: 99,
        sessionId: "ses_old",
        sessionFilePath: sesOld,
      },
      initialMessageCount: 6,
      transcriptLengthBeforeSend: 6,
      transcriptSessionFilePath: sesOld,
      ownSessionConfirmedAtWaitStart: ownSessionConfirmedAtWaitStart(runningBorrowed, sesOld),
      options: {
        pollIntervalMs: 0,
        maxWaitMs: 30_000,
        emptyWaitingGraceMs: 1000,
        sessionAttributionGraceMs: 30_000,
      },
      onAssistantMessage: (message) => emitted.push(message),
    });
    expect(Date.now() - started).toBeGreaterThanOrEqual(0);
    expect(polls).toBeGreaterThanOrEqual(4);
    expect(emitted.map((m) => m.content)).toEqual(["LATE-REPLY"]);
    expect(result.sessionFilePath).toBe(sesNew);
  });

  it("does not replay a prior assistant when initialMessageCount respects transcriptLengthBeforeSend", async () => {
    const waiting = makeAgent({ status: AgentStatus.WAITING });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([waiting]),
    };
    const conversation = [
      makeMessage({ role: "user", content: "first" }),
      makeMessage({ role: "assistant", content: "PONG" }),
    ];
    const adapter = {
      getConversation: vi.fn<() => ConversationMessage[]>().mockReturnValue(conversation),
    };
    const emitted: ConversationMessage[] = [];
    const baseline = conversationBaselineForWait(conversation);
    expect(baseline).toBe(1);

    const replay = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "opencode",
        pid: 10,
        sessionId: "ses_1",
        sessionFilePath: "/tmp/opencode.db::ses_1",
      },
      initialMessageCount: initialMessageCountForWait(
        conversation,
        conversation.length,
        "/tmp/opencode.db::ses_1",
        "/tmp/opencode.db::ses_1",
      ),
      transcriptLengthBeforeSend: conversation.length,
      transcriptSessionFilePath: "/tmp/opencode.db::ses_1",
      ownSessionConfirmedAtWaitStart: true,
      options: { pollIntervalMs: 0, maxWaitMs: 1000, emptyWaitingGraceMs: 0 },
      onAssistantMessage: (message) => emitted.push(message),
    });

    expect(emitted).toEqual([]);
    expect(replay.messages).toEqual([]);
  });

  it("returns quickly on a confirmed session when the prompt is not in the slice yet", async () => {
    const waiting = makeAgent({ status: AgentStatus.WAITING });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([waiting]),
    };
    const adapter = {
      getConversation: vi
        .fn<() => ConversationMessage[]>()
        .mockReturnValue([
          makeMessage({ role: "user", content: "prior" }),
          makeMessage({ role: "assistant", content: "prior reply" }),
        ]),
    };
    const onStatus = vi.fn<(message: string) => void>();
    const started = Date.now();
    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "claude",
        pid: 10,
        sessionId: "session-1",
        sessionFilePath: "/tmp/session.jsonl",
      },
      initialMessageCount: 2,
      ownSessionConfirmedAtWaitStart: true,
      transcriptLengthBeforeSend: 0,
      transcriptSessionFilePath: "/tmp/session.jsonl",

      options: { pollIntervalMs: 0, maxWaitMs: 5000, emptyWaitingGraceMs: 1000 },
      onAssistantMessage: () => {},
      onStatus,
    });
    expect(result.messages).toEqual([]);
    expect(onStatus).toHaveBeenCalledWith(
      expect.stringContaining("returned to waiting without assistant output"),
    );
    expect(Date.now() - started).toBeLessThan(2500);
  });

  it("keeps polling briefly when waiting status appears before assistant transcript output", async () => {
    const waiting = makeAgent({ status: AgentStatus.WAITING });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([waiting]),
    };
    const adapter = {
      getConversation: vi
        .fn<() => ConversationMessage[]>()
        .mockReturnValueOnce([makeMessage({ role: "user", content: "new prompt" })])
        .mockReturnValueOnce([
          makeMessage({ role: "user", content: "new prompt" }),
          makeMessage({ role: "assistant", content: "flushed response" }),
        ]),
    };
    const onAssistantMessage = vi.fn();
    const onStatus = vi.fn<(message: string) => void>();

    const result = await waitForAgentResponse({
      manager,
      adapter,
      target: {
        id: "repo-a",
        name: "repo-a",
        type: "claude",
        pid: 10,
        sessionId: "session-1",
        sessionFilePath: "/tmp/session.jsonl",
      },
      initialMessageCount: 0,
      transcriptLengthBeforeSend: 0,
      transcriptSessionFilePath: "/tmp/session.jsonl",

      options: { pollIntervalMs: 0, maxWaitMs: 1000 },
      onAssistantMessage,
      onStatus,
    });

    expect(result.messages).toEqual([
      expect.objectContaining({ role: "assistant", content: "flushed response" }),
    ]);
    expect(onAssistantMessage).toHaveBeenCalledWith(
      expect.objectContaining({ role: "assistant", content: "flushed response" }),
    );
    expect(onStatus).not.toHaveBeenCalledWith(
      'Agent "repo-a" returned to waiting without assistant output.',
    );
  });

  it("waits for the configured poll interval before polling again", async () => {
    vi.useFakeTimers();
    try {
      const running = makeAgent({ status: AgentStatus.RUNNING });
      const waiting = makeAgent({ status: AgentStatus.WAITING });
      const manager = {
        listAgents: vi
          .fn<() => Promise<AgentInfo[]>>()
          .mockResolvedValueOnce([running])
          .mockResolvedValueOnce([waiting]),
      };
      const adapter = {
        getConversation: vi
          .fn<() => ConversationMessage[]>()
          .mockReturnValue([makeMessage({ role: "assistant", content: "delayed response" })]),
      };

      const promise = waitForAgentResponse({
        manager,
        adapter,
        target: {
          id: "repo-a",
          name: "repo-a",
          type: "claude",
          pid: 10,
          sessionId: "session-1",
          sessionFilePath: "/tmp/session.jsonl",
        },
        initialMessageCount: 0,
        transcriptLengthBeforeSend: 0,
        transcriptSessionFilePath: "/tmp/session.jsonl",

        options: { pollIntervalMs: 25, maxWaitMs: 1000 },
        onAssistantMessage: vi.fn(),
      });

      await Promise.resolve();
      await Promise.resolve();
      expect(manager.listAgents).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(25);
      const result = await promise;

      expect(result.finalStatus).toBe(AgentStatus.WAITING);
      expect(manager.listAgents).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails after the defensive timeout is reached", async () => {
    const running = makeAgent({ status: AgentStatus.RUNNING });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([running]),
    };
    const adapter = {
      getConversation: vi.fn<() => ConversationMessage[]>().mockReturnValue([]),
    };

    await expect(
      waitForAgentResponse({
        manager,
        adapter,
        target: {
          id: "repo-a",
          name: "repo-a",
          type: "claude",
          pid: 10,
          sessionId: "session-1",
          sessionFilePath: "/tmp/session.jsonl",
        },
        initialMessageCount: 0,
        transcriptLengthBeforeSend: 0,
        transcriptSessionFilePath: "/tmp/session.jsonl",

        options: { pollIntervalMs: 0, maxWaitMs: 0 },
        onAssistantMessage: vi.fn(),
      }),
    ).rejects.toThrow('Timed out waiting for agent "repo-a" after 0ms.');
  });

  it("does not sleep past the remaining timeout", async () => {
    vi.useFakeTimers();
    const setTimeoutSpy = vi.spyOn(global, "setTimeout");
    let assertionError: unknown;

    try {
      const running = makeAgent({ status: AgentStatus.RUNNING });
      const manager = {
        listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([running]),
      };
      const adapter = {
        getConversation: vi.fn<() => ConversationMessage[]>().mockReturnValue([]),
      };

      const promise = waitForAgentResponse({
        manager,
        adapter,
        target: {
          id: "repo-a",
          name: "repo-a",
          type: "claude",
          pid: 10,
          sessionId: "session-1",
          sessionFilePath: "/tmp/session.jsonl",
        },
        initialMessageCount: 0,
        transcriptLengthBeforeSend: 0,
        transcriptSessionFilePath: "/tmp/session.jsonl",

        options: { pollIntervalMs: 25, maxWaitMs: 10 },
        onAssistantMessage: vi.fn(),
      });

      await Promise.resolve();
      await Promise.resolve();

      try {
        expect(setTimeoutSpy.mock.calls[0]?.[1]).toBe(10);
      } catch (error) {
        assertionError = error;
      }

      vi.advanceTimersByTime(25);
      await expect(promise).rejects.toThrow('Timed out waiting for agent "repo-a" after 10ms.');

      if (assertionError) {
        throw assertionError;
      }
    } finally {
      setTimeoutSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("uses the configured timeout label in timeout errors", async () => {
    const running = makeAgent({ status: AgentStatus.RUNNING });
    const manager = {
      listAgents: vi.fn<() => Promise<AgentInfo[]>>().mockResolvedValue([running]),
    };
    const adapter = {
      getConversation: vi.fn<() => ConversationMessage[]>().mockReturnValue([]),
    };

    await expect(
      waitForAgentResponse({
        manager,
        adapter,
        target: {
          id: "repo-a",
          name: "repo-a",
          type: "claude",
          pid: 10,
          sessionId: "session-1",
          sessionFilePath: "/tmp/session.jsonl",
        },
        initialMessageCount: 0,
        transcriptLengthBeforeSend: 0,
        transcriptSessionFilePath: "/tmp/session.jsonl",

        options: { pollIntervalMs: 0, maxWaitMs: 0, timeoutLabel: "1500ms" },
        onAssistantMessage: vi.fn(),
      }),
    ).rejects.toThrow('Timed out waiting for agent "repo-a" after 1500ms.');
  });
});

describe("daemon group fanout", () => {
  it("rejects invalid send target combinations", () => {
    expect(() => assertSendTargetOptions({})).toThrow("Use exactly one of --id or --group.");
    expect(() => assertSendTargetOptions({ id: "aa", group: "team" })).toThrow(
      "Use exactly one of --id or --group.",
    );
    expect(() => assertSendTargetOptions({ group: "team", wait: true })).toThrow(
      "Use --wait only with --id",
    );
    expect(() => assertSendTargetOptions({ group: "team", json: true })).toThrow(
      "Use --json only with --id",
    );
    expect(() => assertSendTargetOptions({ id: "aa", wait: true, timeout: "1.5s" })).toThrow(
      "Invalid --timeout",
    );
  });
  const reporter = { info: vi.fn(), warning: vi.fn(), success: vi.fn(), error: vi.fn() };
  const focusManager = { findTerminal: vi.fn() };
  const lookupAgent = vi.fn();
  const writer = vi.fn();
  const group = { name: "team", members: ["first", "second"], createdAt: "", updatedAt: "" };
  function entry(name: string, pid: number, alive = true) {
    return {
      name,
      pid,
      alive,
      type: "claude",
      runtime: "tmux",
      runtimeRef: null,
      cwd: "/repo",
      pinned: false,
    };
  }
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    writer.mockResolvedValue(undefined);
    focusManager.findTerminal.mockImplementation(async (pid) => ({
      type: "tmux",
      identifier: String(pid),
    }));
  });
  afterEach(() => {
    process.exitCode = undefined;
  });
  it("resolves all members through agent.lookup and sends in order without spurious busy warnings", async () => {
    lookupAgent
      .mockResolvedValueOnce(entry("first", 10))
      .mockResolvedValueOnce(entry("second", 11));
    await sendToAgentGroup({ group, prompt: "hello", lookupAgent, focusManager, writer, reporter });
    expect(lookupAgent.mock.calls.map((c) => c[0])).toEqual(["first", "second"]);
    expect(writer).toHaveBeenNthCalledWith(1, { type: "tmux", identifier: "10" }, "hello");
    expect(writer).toHaveBeenNthCalledWith(2, { type: "tmux", identifier: "11" }, "hello");
    expect(reporter.warning).not.toHaveBeenCalled();
    expect(reporter.success).toHaveBeenCalledWith('Sent message to 2 agent(s) in group "team".');
  });
  it("refuses all delivery when a member is missing or dead", async () => {
    lookupAgent
      .mockRejectedValueOnce(new DaemonRpcError("missing", "not_found"))
      .mockResolvedValueOnce(entry("second", 11, false));
    await sendToAgentGroup({ group, prompt: "hello", lookupAgent, focusManager, writer, reporter });
    expect(writer).not.toHaveBeenCalled();
    expect(focusManager.findTerminal).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    expect(reporter.error).toHaveBeenCalledWith("  - first: missing");
  });
  it("aborts and rethrows daemon transport failures without misreporting missing members", async () => {
    lookupAgent.mockRejectedValueOnce(new Error("daemon socket closed"));
    await expect(
      sendToAgentGroup({ group, prompt: "hello", lookupAgent, focusManager, writer, reporter }),
    ).rejects.toThrow("daemon socket closed");
    expect(lookupAgent).toHaveBeenCalledTimes(1);
    expect(reporter.error).not.toHaveBeenCalled();
    expect(writer).not.toHaveBeenCalled();
  });
  it("requires an upgrade when agent.lookup is unsupported", async () => {
    lookupAgent.mockRejectedValueOnce(new DaemonRpcError("unknown method: agent.lookup"));
    await expect(
      sendToAgentGroup({ group, prompt: "hello", lookupAgent, focusManager, writer, reporter }),
    ).rejects.toThrow(/upgrade|restart/i);
    expect(lookupAgent).toHaveBeenCalledTimes(1);
  });
  it("deduplicates daemon targets and continues after delivery failure", async () => {
    lookupAgent
      .mockResolvedValueOnce(entry("first", 10))
      .mockResolvedValueOnce(entry("second", 11))
      .mockResolvedValueOnce(entry("alias", 10));
    writer.mockRejectedValueOnce(new Error("send failed"));
    await sendToAgentGroup({
      group: { ...group, members: ["first", "second", "alias"] },
      prompt: "hello",
      lookupAgent,
      focusManager,
      writer,
      reporter,
    });
    expect(writer).toHaveBeenCalledTimes(2);
    expect(reporter.info).toHaveBeenCalledWith(
      'Skipped duplicate target "alias" from group member "alias".',
    );
    expect(reporter.error).toHaveBeenCalledWith(
      'Sent message to 1 agent(s), failed for 1 agent(s) in group "team".',
    );
    expect(process.exitCode).toBe(1);
  });
});
