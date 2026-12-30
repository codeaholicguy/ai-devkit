import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import {
  normalizeOpenCodePrompt,
  readOpenCodeSendHint,
  writeOpenCodeSendHint,
} from "../../src/utils/opencode-send-hints.js";

describe("opencode-send-hints", () => {
  let homeDir: string;

  afterEach(() => {
    rmSync(homeDir, { recursive: true, force: true });
  });

  it("round-trips a hint file keyed by pid", () => {
    homeDir = mkdtempSync(join(tmpdir(), "oc-hints-"));
    const entry = {
      pid: 4242,
      cwd: "/work/repo",
      prompt: "Reply with exactly PONG",
      sentAtMs: 1_700_000_000_000,
    };
    writeOpenCodeSendHint(homeDir, entry);
    expect(readOpenCodeSendHint(homeDir, 4242)).toEqual(entry);
  });

  it("normalizes whitespace in prompts for matching", () => {
    expect(normalizeOpenCodePrompt("  hello   world \n")).toBe("hello world");
  });
});