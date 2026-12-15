import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { run } from "./helpers";

describe("E2E CLI runner", () => {
  let dir: string;
  let env: Record<string, string>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ai-devkit-runner-"));
    const preload = join(dir, "fixture.cjs");
    writeFileSync(
      preload,
      `
const fs = require('node:fs');
fs.writeSync(1, JSON.stringify({
  args: process.argv.slice(2),
  cwd: process.cwd(),
  input: fs.readFileSync(0, 'utf8'),
}));
fs.writeSync(2, 'fixture stderr');
if (process.env.AI_DEVKIT_TEST_WAIT === '1') {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);
}
process.exit(Number(process.env.AI_DEVKIT_TEST_EXIT_CODE ?? '0'));
`,
    );
    env = { NODE_OPTIONS: `--require ${JSON.stringify(preload)}` };
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it.each([0, 7])("preserves argv and stdin and captures both streams with exit %i", (exitCode) => {
    const cwd = join(dir, "O'Brien (café)");
    mkdirSync(cwd);
    const args = ["argument with spaces", `O'Brien said "hello"`, "café & 雪; (draft)"];
    const input = "first line\nsecond line";

    const result = run(args, {
      cwd,
      env: { ...env, AI_DEVKIT_TEST_EXIT_CODE: String(exitCode) },
      input,
    });

    expect(JSON.parse(result.stdout)).toEqual({ args, cwd: realpathSync(cwd), input });
    expect(result).toMatchObject({
      stderr: "fixture stderr",
      exitCode,
      signal: null,
      timedOut: false,
    });
  });

  it("reports the signal and fallback exit code when a child times out", () => {
    const result = run([], {
      env: { ...env, AI_DEVKIT_TEST_WAIT: "1" },
      input: "",
      timeout: 500,
    });

    expect(result).toMatchObject({ exitCode: 1, signal: "SIGTERM", timedOut: true });
  });

  it("throws on launch errors", () => {
    expect(() => run([], { cwd: join(dir, "missing-directory") })).toThrow(/ENOENT/);
  });
});
