import fs from "fs";
import os from "os";
import path from "path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { DurableAgentRepository } from "../../src/durable/DurableAgentRepository.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "durable-agent-sqlite-"));
  roots.push(root);
  const cwd = path.join(root, "project");
  fs.mkdirSync(cwd);
  return { root, cwd, dbPath: path.join(root, "state", "agents.db") };
}

describe("DurableAgentRepository SQLite concurrency", () => {
  it("allows exactly one acquisition across two connections", async () => {
    const { cwd, dbPath } = fixture();
    const identity = { pid: process.pid, startedAt: "owner-start" };
    const processInspector = {
      getIdentity: (pid: number) => (pid === process.pid ? identity : null),
    };
    const first = new DurableAgentRepository({ dbPath, processInspector });
    const second = new DurableAgentRepository({ dbPath, processInspector });
    const agent = await first.create({ name: "race", cwd });
    const results = await Promise.allSettled([
      first.acquireRun(agent.id),
      second.acquireRun(agent.id),
    ]);
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    const rejected = results.find(({ status }) => status === "rejected");
    expect(rejected).toMatchObject({ reason: { code: "DURABLE_AGENT_BUSY" } });
  });

  it("accepts deprecated lock options without creating lock artifacts", async () => {
    const { root, cwd, dbPath } = fixture();
    const repository = new DurableAgentRepository({
      dbPath,
      lockTimeoutMs: 1,
      incompleteLockGraceMs: 1,
      mutationLockStaleMs: 1,
    });
    await repository.create({ name: "lockless", cwd });
    expect(fs.existsSync(`${dbPath}.lock`)).toBe(false);
    expect(fs.existsSync(path.join(root, "state", "durable-agent-locks"))).toBe(false);
  });

  it("keeps readonly listing pure", async () => {
    const { cwd, dbPath } = fixture();
    const live = new Map([[process.pid, "owner-start"]]);
    const processInspector = {
      getIdentity: (pid: number) => {
        const startedAt = live.get(pid);
        return startedAt ? { pid, startedAt } : null;
      },
    };
    const writable = new DurableAgentRepository({ dbPath, processInspector });
    const agent = await writable.create({ name: "readonly", cwd });
    await writable.acquireRun(agent.id);
    live.clear();
    const readonly = new DurableAgentRepository({ dbPath, readonly: true, processInspector });
    expect((await readonly.list())[0]?.state).toBe("running");
  });

  it("rejects stale tokens and caps the persisted completion summary", async () => {
    const { cwd, dbPath } = fixture();
    const processInspector = { getIdentity: (pid: number) => ({ pid, startedAt: "owner-start" }) };
    const repository = new DurableAgentRepository({ dbPath, processInspector });
    const agent = await repository.create({ name: "token", cwd });
    const run = await repository.acquireRun(agent.id);
    await expect(
      repository.recordProviderProcess(agent.id, "stale", { pid: 42, startedAt: "provider" }),
    ).rejects.toMatchObject({ code: "DURABLE_AGENT_REPOSITORY" });
    const completed = await repository.completeRun(agent.id, run.token, {
      status: "succeeded",
      exitCode: 0,
      summary: "x".repeat(5000),
      sessionHealth: "healthy",
    });
    expect(completed.lastResult?.summary).toHaveLength(4096);
  });

  it("does not reconcile over ownership changed after process inspection", async () => {
    const { cwd, dbPath } = fixture();
    let inspect: (() => void) | undefined;
    const processInspector = {
      getIdentity: (pid: number) => {
        if (inspect) inspect();
        return inspect ? null : { pid, startedAt: "owner-start" };
      },
    };
    const repository = new DurableAgentRepository({ dbPath, processInspector });
    const agent = await repository.create({ name: "cas", cwd });
    await repository.acquireRun(agent.id);
    const other = new Database(dbPath);
    inspect = () => {
      inspect = undefined;
      other
        .prepare(`UPDATE durable_agents SET
                active_run_token = 'replacement-token', active_owner_started_at = 'replacement-owner'
                WHERE id = ?`)
        .run(agent.id);
    };

    await repository.reconcile();

    expect(
      other
        .prepare("SELECT state, active_run_token FROM durable_agents WHERE id = ?")
        .get(agent.id),
    ).toEqual({ state: "running", active_run_token: "replacement-token" });
    other.close();
  });

  it.each([
    { operation: "acquireRun", previousProviderStart: null },
    { operation: "reconcile", previousProviderStart: null },
    { operation: "acquireRun", previousProviderStart: "old-provider-start" },
    { operation: "reconcile", previousProviderStart: "old-provider-start" },
  ] as const)(
    "$operation preserves a provider registered during inspection (previous start: $previousProviderStart)",
    async ({ operation, previousProviderStart }) => {
      const { cwd, dbPath } = fixture();
      const owner = new DurableAgentRepository({
        dbPath,
        processInspector: { getIdentity: (pid) => ({ pid, startedAt: "old-owner-start" }) },
      });
      const agent = await owner.create({ name: "provider-race", cwd });
      const { token } = await owner.acquireRun(agent.id);
      const provider = { pid: process.pid + 1, startedAt: "live-provider-start" };
      if (previousProviderStart !== null) {
        await owner.recordProviderProcess(agent.id, token, {
          pid: provider.pid,
          startedAt: previousProviderStart,
        });
      }

      let registration: Promise<void> | undefined;
      const recovering = new DurableAgentRepository({
        dbPath,
        processInspector: {
          getIdentity(pid) {
            if (!registration) {
              registration = owner.recordProviderProcess(agent.id, token, provider);
            }
            return pid === provider.pid ? provider : { pid, startedAt: "new-owner-start" };
          },
        },
      });

      if (operation === "acquireRun") {
        await expect(recovering.acquireRun(agent.id)).rejects.toMatchObject({
          code: "DURABLE_AGENT_BUSY",
        });
      } else {
        await recovering.reconcile();
      }
      await registration;

      expect(await recovering.getById(agent.id)).toMatchObject({
        state: "running",
        sessionHealth: "uninitialized",
        lastResult: null,
        activeRun: { token, provider },
      });
    },
  );

  it("maps a corrupt database to a store error", () => {
    const { dbPath } = fixture();
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    fs.writeFileSync(dbPath, "not sqlite");
    expect(() => new DurableAgentRepository({ dbPath })).toThrow(
      /Cannot open durable-agent database/,
    );
  });
});
