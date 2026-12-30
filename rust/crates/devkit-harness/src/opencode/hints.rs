//! CLI send hints — mirrors `packages/agent-manager/src/utils/opencode-send-hints.ts`.

use serde::Deserialize;
use std::fs;
use std::path::{Path, PathBuf};

const HINT_DIR: &str = ".ai-devkit/opencode-send-hints";
const SLACK_MS: i64 = 5_000;

#[derive(Debug, Clone, Deserialize)]
pub struct OpenCodeSendHint {
    pub pid: i64,
    pub cwd: String,
    pub prompt: String,
    #[serde(rename = "sentAtMs")]
    pub sent_at_ms: i64,
}

pub fn normalize_opencode_prompt(prompt: &str) -> String {
    prompt.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn hint_path(home: &Path, pid: i64) -> PathBuf {
    home.join(HINT_DIR).join(format!("{pid}.json"))
}

pub fn read_send_hint(home: &Path, pid: i64) -> Option<OpenCodeSendHint> {
    let raw = fs::read_to_string(hint_path(home, pid)).ok()?;
    serde_json::from_str(&raw).ok()
}

pub fn read_send_hints_for_pids(home: &Path, pids: &[i64]) -> Vec<OpenCodeSendHint> {
    pids.iter()
        .filter_map(|pid| read_send_hint(home, *pid))
        .collect()
}

pub const SEND_HINT_SLACK_MS: i64 = SLACK_MS;