import * as fs from "fs";
import * as path from "path";

export interface OpenCodeSendHint {
  pid: number;
  cwd: string;
  prompt: string;
  sentAtMs: number;
}

const HINT_DIR = ".ai-devkit/opencode-send-hints";
const SLACK_MS = 5_000;

export function normalizeOpenCodePrompt(prompt: string): string {
  return prompt.trim().replace(/\s+/g, " ");
}

export function getOpenCodeSendHintPath(homeDir: string, pid: number): string {
  return path.join(homeDir, HINT_DIR, `${pid}.json`);
}

export function writeOpenCodeSendHint(homeDir: string, hint: OpenCodeSendHint): void {
  const filePath = getOpenCodeSendHintPath(homeDir, hint.pid);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(hint), "utf-8");
}

export function readOpenCodeSendHint(homeDir: string, pid: number): OpenCodeSendHint | null {
  try {
    const raw = fs.readFileSync(getOpenCodeSendHintPath(homeDir, pid), "utf-8");
    const parsed = JSON.parse(raw) as OpenCodeSendHint;
    if (
      typeof parsed.pid !== "number" ||
      typeof parsed.cwd !== "string" ||
      typeof parsed.prompt !== "string" ||
      typeof parsed.sentAtMs !== "number"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function removeOpenCodeSendHint(homeDir: string, pid: number): void {
  try {
    fs.unlinkSync(getOpenCodeSendHintPath(homeDir, pid));
  } catch {
    /* ignore */
  }
}

export function readOpenCodeSendHintsForPids(
  homeDir: string,
  pids: readonly number[],
): OpenCodeSendHint[] {
  const out: OpenCodeSendHint[] = [];
  for (const pid of pids) {
    const hint = readOpenCodeSendHint(homeDir, pid);
    if (hint) out.push(hint);
  }
  return out;
}

/** Exported for assignment logic parity tests. */
export const OPENCODE_SEND_HINT_SLACK_MS = SLACK_MS;