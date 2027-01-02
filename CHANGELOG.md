# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

- Added `-f, --force` to `ai-devkit skill update` to overwrite locally copied project skills (`mode: "copy"`) from updated registries, and warn when copied skills are skipped without `--force`.

## [0.78.0] - 2026-11-24

- [3afb3fc4](https://github.com/codeaholicguy/ai-devkit/pull/458) Agent groups are now managed by devkitd in `daemon.db`: new `group.*` RPCs, CLI routing through the daemon, and a one-time import with an ownership fence.
- [7528c760](https://github.com/codeaholicguy/ai-devkit/pull/456) Durable agents and provider runs are now managed by devkitd: new `durable.*` RPCs, launch profiles, run reconciliation, and an `agents.db` migration with fence.
- [b6b2351b](https://github.com/codeaholicguy/ai-devkit/pull/480) Docs: marked Kiro project init as supported in the README table.
- [210605ad](https://github.com/codeaholicguy/ai-devkit/pull/479) Improved `memory store` ergonomics for agents.
- [ea58d363](https://github.com/codeaholicguy/ai-devkit/pull/474) Fixed the Pi discovery no-match cache same-second flake.
- [fe694edd](https://github.com/codeaholicguy/ai-devkit/pull/477) `install` now skips unreachable optional skills instead of failing.
- [09676f20](https://github.com/codeaholicguy/ai-devkit/pull/478) Wired `install --yes` to non-interactive mode.

## [0.77.0] - 2026-11-19

- [2227788c](https://github.com/codeaholicguy/ai-devkit/pull/476) Added Kiro skill installation for `init`, `install`, and `setup`.
- [c3108b6b](https://github.com/codeaholicguy/ai-devkit/pull/472) Added Antigravity (agy) subscription quota tracking to `ai-devkit capacity`.
- [47ffc9ca](https://github.com/codeaholicguy/ai-devkit/pull/454) Added `ai-devkit plugin update [package]` to update configured plugins to the latest version, including major bumps.
- [853c0ae4](https://github.com/codeaholicguy/ai-devkit/pull/455) `plugin list` now shows each plugin's installed version.
- [30da3467](https://github.com/codeaholicguy/ai-devkit/pull/457) Prepared ai-devkit for Cursor Marketplace submission.
- [a8c06b70](https://github.com/codeaholicguy/ai-devkit/commit/a8c06b70022f609ad852f24a905bc3ba0fe3e8aa) devkitd now emits `agent.disappeared` for agents killed via `agent kill`.
- [fadc602a](https://github.com/codeaholicguy/ai-devkit/pull/453) Lifecycle skill startup validation now accepts global-first skill coverage.
- [6c598d86](https://github.com/codeaholicguy/ai-devkit/commit/6c598d86dd8cc960f8d936a3be5d33ddf5241cbd) Lifecycle skills now weigh options on safer, simpler, more scalable choices.
- [332d65c6](https://github.com/codeaholicguy/ai-devkit/pull/466) Moved git-worktree lint unit tests to the e2e suite to guard against git index corruption (#427).
- [d2b398b4](https://github.com/codeaholicguy/ai-devkit/pull/468) Closed #419 with a bare-dot local registry e2e test.
- [ee2a43ac](https://github.com/codeaholicguy/ai-devkit/pull/470) Updated docs: refreshed tagline, documented the Node 22 requirement, and added Kiro setup.
- [b810c915](https://github.com/codeaholicguy/ai-devkit/pull/473) Added the contributor guide and GitHub issue/PR templates.
- [81619d7e](https://github.com/codeaholicguy/ai-devkit/pull/475) Added the cross-vendor lead and worker agent recipe to the docs.

## [0.76.1] - 2026-11-13

- [924f6cc6](https://github.com/codeaholicguy/ai-devkit/pull/449) Shipped the devkitd daemon binary rebuild: daemon platform packages now include the live session-mapping fix, so cli installs run a daemon whose `agent list` carries session fields (0.76.0 skipped daemon-client, leaving the published binaries on the pre-fix build).

## [0.76.0] - 2026-11-13

- [2f4bdcce](https://github.com/codeaholicguy/ai-devkit/pull/450) Required explicit loading of lifecycle sub-skills in `dev-lifecycle` so each phase runs its own skill instructions instead of relying on the orchestrator's summary.
- [7f2cad28](https://github.com/codeaholicguy/ai-devkit/pull/451) Task tracking now records feedback and rework loops, so rework cycles and reviewer feedback stay attached to the task record.
- [b580a715](https://github.com/codeaholicguy/ai-devkit/pull/448) Added the event-driven `agent wait` command: it blocks until a running agent changes state (waiting, idle, exited, or appeared).
- [924f6cc6](https://github.com/codeaholicguy/ai-devkit/pull/449) Fixed live session resolution: the pi-session-tracker extension writes session files via plain-file read-modify-write, devkitd sweeps harness mapping files to map pids to session files, and the devkitd `agent list` answer is now authoritative for sessions.
- [320d769f](https://github.com/codeaholicguy/ai-devkit/pull/447) Routed `agent open` through the devkitd daemon lookup instead of resolving agents locally.
- [0e787706](https://github.com/codeaholicguy/ai-devkit/pull/452) Fixed the console missing sessions attached after startup: devkitd now emits `agent.session_attached` so late session files are picked up.

## [0.75.0] - 2026-11-12

- [8b38a8c](https://github.com/codeaholicguy/ai-devkit/pull/446) Published runtime-only packages with explicit file allowlists, moved tests outside build inputs, and aligned package versions for a clean release.

## [0.74.0] - 2026-11-12

- [6ddfed6](https://github.com/codeaholicguy/ai-devkit/pull/429) Fixed plugin tests to resolve the memory-dashboard manifest from the repository root.
- [d318384](https://github.com/codeaholicguy/ai-devkit/pull/433) Made Nx build project dependencies before running tests.
- [0499c7b](https://github.com/codeaholicguy/ai-devkit/pull/432) Moved CI and publishing off Node 20 and raised the supported Node version to 22 or later.
- [599987e](https://github.com/codeaholicguy/ai-devkit/pull/434) Added Antigravity CLI onboarding.
- [39bd1c4](https://github.com/codeaholicguy/ai-devkit/pull/435) Installed built-in skills consistently for all supported agents.
- [84ac2f9](https://github.com/codeaholicguy/ai-devkit/pull/436) Added Kiro, Copilot, Devin, and Muse setup targets.
- [88f82aa](https://github.com/codeaholicguy/ai-devkit/pull/440) Moved memory-dashboard and task-manager plugins to the ai-devkit-plugins repository.
- [e4a3a7c](https://github.com/codeaholicguy/ai-devkit/pull/439) Fixed built-in skill installation for Antigravity CLI.
- [1f62604](https://github.com/codeaholicguy/ai-devkit/pull/437) Restarted stale devkitd processes after CLI upgrades.
- [5e15bb9](https://github.com/codeaholicguy/ai-devkit/pull/438) Routed agent list and detail through the devkitd agent.list API.
- [706ee34](https://github.com/codeaholicguy/ai-devkit/pull/441) Moved real-artifact tests into the e2e suite and tested on Node 22, 24, and 26.
- [a01028f](https://github.com/codeaholicguy/ai-devkit/pull/442) Fixed a race in the devkitd cached agent-list test.
- [d17c742](https://github.com/codeaholicguy/ai-devkit/pull/443) Migrated agent kill and rename to devkitd.
- [a4c4af8](https://github.com/codeaholicguy/ai-devkit/pull/444) Routed agent send through daemon lookup.
- [aaa12fa](https://github.com/codeaholicguy/ai-devkit/pull/445) Offered dev-simplify after lifecycle implementation checks.

## [0.73.1] - 2026-11-09

- [8eddfc0](https://github.com/codeaholicguy/ai-devkit/commit/8eddfc0) Rounded fractional quota amounts in capacity output: used/total figures such as the OpenAI spend-control window now render with at most two decimals (e.g. `33.44/3000`) instead of long floats.

## [0.73.0] - 2026-11-09

- [69fac4e](https://github.com/codeaholicguy/ai-devkit/commit/69fac4e) Added the OpenAI spend-control quota to codex capacity: usage now includes a "Spend control" credit-limit window, and a reached spend-control limit marks the provider unavailable.
- [5e7404d](https://github.com/codeaholicguy/ai-devkit/pull/426) Raised the agent-orchestration skill's polling interval to 15 minutes.
- [4604e86](https://github.com/codeaholicguy/ai-devkit/commit/4604e86) Fixed `ai-devkit setup` failing with "stringify can only be called with an object" when `~/.codex/config.toml` MCP servers contain number or boolean values; only changed entries are rewritten so foreign tables stay byte-for-byte.

## [0.72.0] - 2026-11-03

- [de74bf0](https://github.com/codeaholicguy/ai-devkit/pull/418) Closed duplicate-name holes in `agent start`: the daemon re-imports the legacy registry under the start lock and treats a live pid as name-in-use even when tombstoned, so duplicates are rejected with a clear `name_in_use` error and names are reusable after `agent kill`.
- [5fb9330](https://github.com/codeaholicguy/ai-devkit/pull/423) Kept waiting agents from decaying to `idle`: harness session parsers now treat a session whose last message came from the assistant as waiting, regardless of the idle timer.
- [9c55339](https://github.com/codeaholicguy/ai-devkit/commit/9c55339) Tightened `verify`: any change a user or caller sees now requires `dev-smoke` evidence (not just "feature works" claims), and completion reports must list test, lint, regression, and smoke results, making skipped checks visible.
- [5e0b67d](https://github.com/codeaholicguy/ai-devkit/pull/420) Fixed skill registry source detection to decide local-vs-git by the filesystem instead of string shape: scheme-less values that resolve to an existing directory (`.`, `myfolder`, `~/x`) are local registries, and only URL-shaped or nonexistent targets fall through to git.
- [3f90d45](https://github.com/codeaholicguy/ai-devkit/commit/3f90d45) Added the built-in `dev-retro` skill: an evidence-based retrospective that turns friction into durable fixes, automation first. `dev-lifecycle` and `dev-debug` offer it and run it only if the user agrees.
- [fdbfb3a](https://github.com/codeaholicguy/ai-devkit/commit/fdbfb3a) Wired `dev-smoke` into other skills: `verify` requires it for "feature works" claims on user-facing changes, `dev-refactor` and `dev-simplify` compare runs before and after, `dev-debug` uses it as the repro, and `dev-lifecycle` runs it before code review.
- [aa06cf5](https://github.com/codeaholicguy/ai-devkit/commit/aa06cf5) Added server start, readiness, and teardown helpers plus HTTP status checks to the `dev-smoke` shell template, and API checks now cover response bodies and error cases.
- [67dfb01](https://github.com/codeaholicguy/ai-devkit/commit/67dfb01) Extended `dev-smoke` to UI and web changes: real-browser checks with a disposable Playwright template, fresh browser contexts, console-error checks, and screenshots as evidence.
- [167a682](https://github.com/codeaholicguy/ai-devkit/commit/167a682) Added the built-in `dev-smoke` skill: it maps the user flows a change can affect, then builds and runs a disposable sandboxed script to smoke-test them end to end.
- [5dc438c](https://github.com/codeaholicguy/ai-devkit/commit/5dc438c) Made `agent-orchestration` a built-in skill, and skills now refer to other skills by plain name instead of the Codex-only `$skill` form.
- [29155fd](https://github.com/codeaholicguy/ai-devkit/commit/29155fd) Renamed the `structured-debug` skill to `dev-debug` (previously `debug`); reinstall it or update `.ai-devkit.json` to use the new name.
- [08f1a74](https://github.com/codeaholicguy/ai-devkit/commit/08f1a74) Renamed the `simplify-implementation` skill to `dev-simplify` and `refactor` to `dev-refactor`, and made `dev-refactor` a built-in skill; reinstall or update `.ai-devkit.json` to use the new names.

## [0.71.0] - 2026-10-23

- [dad3de5](https://github.com/codeaholicguy/ai-devkit/pull/406) Migrated interactive `agent start` into the devkitd daemon via a new `agent.start` RPC (tmux and herdr runtimes); `daemon.db` is now the agent registry, and `@ai-devkit/daemon-client` adds `startAgent()` and structured `DaemonRpcError`.
- [007cbd0](https://github.com/codeaholicguy/ai-devkit/pull/404) Added multi-agent orchestration, troubleshooting, and permissions docs, and fixed README setup, skill count, and harness table.
- [ff51a61](https://github.com/codeaholicguy/ai-devkit/pull/401) Fixed `agent send --wait` failing with "No session file found" right after `agent start` by waiting for the harness session file to appear.
- [31f5bb4](https://github.com/codeaholicguy/ai-devkit/pull/399) Sharpened memory MCP tool descriptions so agents search before work and after errors, and store/update after tasks without duplicates.
- [05aa14e](https://github.com/codeaholicguy/ai-devkit/commit/05aa14e) Aligned web content with shipped features.
- [cea04b3](https://github.com/codeaholicguy/ai-devkit/commit/cea04b3) Added light and dark themes with a header toggle to the website.
- [162caaf](https://github.com/codeaholicguy/ai-devkit/commit/162caaf) Added web pages for the four missing built-in skills.
- [fec8289](https://github.com/codeaholicguy/ai-devkit/commit/fec8289) Redesigned the web skills catalog and registry browser.
- [171c374](https://github.com/codeaholicguy/ai-devkit/commit/171c374) Corrected capitalisation of FAQ topic titles.
- [52eec02](https://github.com/codeaholicguy/ai-devkit/commit/52eec02) Redesigned the FAQ on the docs reading layout.
- [6581f6d](https://github.com/codeaholicguy/ai-devkit/commit/6581f6d) Redesigned the docs with a grouped sidebar, outline, and search.
- [9eae9bf](https://github.com/codeaholicguy/ai-devkit/pull/375) Fixed the console showing a stale name after renaming an agent; the list now refreshes and reselects the renamed agent.
- [66d2ea6](https://github.com/codeaholicguy/ai-devkit/commit/66d2ea6) Updated web content.

## [0.70.1] - 2026-10-12

- [70e95fc](https://github.com/codeaholicguy/ai-devkit/commit/70e95fc) Expanded the web FAQ, SEO keywords, and social preview image.
- [2475c07](https://github.com/codeaholicguy/ai-devkit/commit/2475c07) Redesigned the homepage with Remotion demos and accessibility fixes.
- [f3379b8](https://github.com/codeaholicguy/ai-devkit/commit/f3379b8) Added Grok CLI and Muse Code to the supported-agents page.
- [033f1f1](https://github.com/codeaholicguy/ai-devkit/pull/370) Corrected all license references to Apache-2.0: the `LICENSE` file has always been Apache License 2.0, but `package.json` fields, `Cargo.toml`, plugin manifests, READMEs, and web content incorrectly stated MIT.
- [cdb15b6](https://github.com/codeaholicguy/ai-devkit/commit/cdb15b6) Added the full-logo navbar assets.
- [d348283](https://github.com/codeaholicguy/ai-devkit/commit/d348283) Rendered the full logo in the navbar.
- [de852a6](https://github.com/codeaholicguy/ai-devkit/commit/de852a6) Moved Telegram bot token validation into channel-connector's shared `validateTelegramBotToken`, redacting the bot token from debug output.
- [86d46ac](https://github.com/codeaholicguy/ai-devkit/pull/372) Fixed devkitd parsing `ps` rows with padded columns on Linux, which left `agent list` permanently empty; empty daemon answers are now cross-checked against local detection.

## [0.70.0] - 2026-10-10

- [5f8c4a4](https://github.com/codeaholicguy/ai-devkit/pull/355) Fixed stale agent types, durable modes, and supported tools in the docs.
- [df6fb0c](https://github.com/codeaholicguy/ai-devkit/pull/356) Fixed stale memory MCP setup instructions to match the setup-first wiring.
- [20ab9a9](https://github.com/codeaholicguy/ai-devkit/pull/357) Rewrote the console start-agent pane docs for the 0.68 UX.
- [7611135](https://github.com/codeaholicguy/ai-devkit/pull/358) Documented `agent session compact`.
- [21e6d54](https://github.com/codeaholicguy/ai-devkit/pull/359) Added `session-compact` to the built-in skills docs.
- [04a9972](https://github.com/codeaholicguy/ai-devkit/pull/360) Documented `memory semantic` and `memory reembed` commands.
- [72746bf](https://github.com/codeaholicguy/ai-devkit/pull/361) Mentioned the Herdr managed runtime in the docs.
- [b1f4b79](https://github.com/codeaholicguy/ai-devkit/pull/362) Documented `agent send --stdin`, `--wait`, `--group`, and `--json`.
- [96204cb](https://github.com/codeaholicguy/ai-devkit/pull/363) Generalized the channel agent prerequisite to any detected harness.
- [1ce388f](https://github.com/codeaholicguy/ai-devkit/pull/364) Updated the getting-started setup description and first-run checks.
- [4b513a9](https://github.com/codeaholicguy/ai-devkit/pull/365) Removed the duplicated prerequisites block.
- [16b6ca2](https://github.com/codeaholicguy/ai-devkit/pull/366) Refreshed the supported-agents example and contributor path.
- [1ecb476](https://github.com/codeaholicguy/ai-devkit/pull/367) Added the observe-and-operate capability to the overview.
- [651f080](https://github.com/codeaholicguy/ai-devkit/commit/651f080) Updated the AI lifecycle docs indexes.
- [d0c42a0](https://github.com/codeaholicguy/ai-devkit/pull/368) Added Muse Code skill install support for project and global installs.
- [708897d](https://github.com/codeaholicguy/ai-devkit/pull/369) Added the Muse Code harness across agent-manager, the CLI, and the Rust devkitd daemon.
- [31047e1](https://github.com/codeaholicguy/ai-devkit/commit/31047e1) Gated fmt and lint checks for Rust and TypeScript in CI.

## [0.69.1] - 2026-10-09

- [c085143](https://github.com/codeaholicguy/ai-devkit/commit/c085143) Fixed the bundled agent console crashing on load: esbuild code splitting exposes only the default export on the lazy React chunk, so destructured `createElement` was `undefined` in the published bundle.
- [3b60a74](https://github.com/codeaholicguy/ai-devkit/commit/3b60a74) Fixed the audit configuration.

## [0.69.0] - 2026-10-09

- Introduced `devkitd`, a Rust coordination daemon with auto-spawning unix-socket server, harness ports for every agent type, per-platform binary packages, and a `daemon` command group in the CLI ([#352](https://github.com/codeaholicguy/ai-devkit/pull/352)).

## [0.68.0] - 2026-10-08

- Wired the memory MCP server globally into all MCP-capable harnesses during setup ([#308](https://github.com/codeaholicguy/ai-devkit/pull/308)).
- Reported Devin usage in `capacity` ([#348](https://github.com/codeaholicguy/ai-devkit/pull/348)).
- Documented `antigravity_cli` and Devin in the start-types table ([#347](https://github.com/codeaholicguy/ai-devkit/pull/347)).
- Rendered the start-agent type selector as a vertical list ([#329](https://github.com/codeaholicguy/ai-devkit/pull/329)).
- Supported j/k field navigation in the start-agent pane ([#331](https://github.com/codeaholicguy/ai-devkit/pull/331)).
- Submitted the start-agent form on Enter in the name field ([#334](https://github.com/codeaholicguy/ai-devkit/pull/334)).
- Showed multiline error output in the start-agent pane ([#336](https://github.com/codeaholicguy/ai-devkit/pull/336)).
- Made Ctrl+C close the active pane before quitting ([#337](https://github.com/codeaholicguy/ai-devkit/pull/337)).
- Selected the newly started agent on success ([#344](https://github.com/codeaholicguy/ai-devkit/pull/344)).
- Remembered the last-used type and cwd across start-agent pane opens ([#345](https://github.com/codeaholicguy/ai-devkit/pull/345)).
- Showed friendly agent type labels in the start-agent pane ([#330](https://github.com/codeaholicguy/ai-devkit/pull/330)).
- Supported Shift+Tab reverse focus in the start-agent pane ([#332](https://github.com/codeaholicguy/ai-devkit/pull/332)).
- Allowed cancelling a pending agent start and showed elapsed time ([#335](https://github.com/codeaholicguy/ai-devkit/pull/335)).
- Showed contextual key hints per focused field ([#333](https://github.com/codeaholicguy/ai-devkit/pull/333)).
- Mapped q to cancel in the start-agent pane ([#338](https://github.com/codeaholicguy/ai-devkit/pull/338)).
- Exposed interactive/durable mode in the start-agent pane ([#339](https://github.com/codeaholicguy/ai-devkit/pull/339)).
- Added an optional initial prompt field to the start-agent pane ([#340](https://github.com/codeaholicguy/ai-devkit/pull/340)).
- Pre-checked harness availability in the start-agent pane ([#341](https://github.com/codeaholicguy/ai-devkit/pull/341)).
- Validated name and cwd client-side before submit ([#342](https://github.com/codeaholicguy/ai-devkit/pull/342)).
- Expanded `~` in cwd and offered recent project dirs ([#343](https://github.com/codeaholicguy/ai-devkit/pull/343)).
- Added a passthrough args field to the start-agent pane ([#346](https://github.com/codeaholicguy/ai-devkit/pull/346)).
- Split agent commands into modules and consolidated shared helpers with no public API changes ([#350](https://github.com/codeaholicguy/ai-devkit/pull/350)).

## [0.67.0] - 2026-10-05

- Added the Devin CLI harness adapter ([#309](https://github.com/codeaholicguy/ai-devkit/pull/309)).
- Ranked skill find results and showed install commands ([be4e7be](https://github.com/codeaholicguy/ai-devkit/commit/be4e7be)).
- Added `--mode` to `skill add` ([24427c6](https://github.com/codeaholicguy/ai-devkit/commit/24427c6)).
- Configured per-skill install mode with copy or link ([362569c](https://github.com/codeaholicguy/ai-devkit/commit/362569c)).
- Documented WezTerm and Ghostty as supported terminals ([0534cd3](https://github.com/codeaholicguy/ai-devkit/commit/0534cd3)).
- Added a Ghostty terminal backend ([a5cf236](https://github.com/codeaholicguy/ai-devkit/commit/a5cf236)).

## [0.66.0] - 2026-09-30

- Started the memory MCP server when launched through the bin symlink ([#303](https://github.com/codeaholicguy/ai-devkit/pull/303)).
- Showed Anthropic usage for the Pi harness ([708e12c](https://github.com/codeaholicguy/ai-devkit/commit/708e12c)).
- Separated harness credentials from capacity providers ([cf1319e](https://github.com/codeaholicguy/ai-devkit/commit/cf1319e)).
- Simplified the agent-manager runtime and terminal structure ([bd76b05](https://github.com/codeaholicguy/ai-devkit/commit/bd76b05)).
- Colocated readiness checks with their harnesses ([817302d](https://github.com/codeaholicguy/ai-devkit/commit/817302d)).
- Reported readiness for all harnesses ([3c0666f](https://github.com/codeaholicguy/ai-devkit/commit/3c0666f)).

## [0.65.1] - 2026-09-29

- Cached incremental session summaries across refreshes so repeated agent listings skip rescanning unchanged transcripts ([#267](https://github.com/codeaholicguy/ai-devkit/pull/267)).
- Used a shared process snapshot in the Antigravity adapter ([#268](https://github.com/codeaholicguy/ai-devkit/pull/268)).
- Excluded Codex helper processes from agent detection so helper invocations no longer show up as agents ([#270](https://github.com/codeaholicguy/ai-devkit/pull/270)).
- Read conversation tails from the end of JSONL transcripts instead of whole files when rendering conversation previews ([#271](https://github.com/codeaholicguy/ai-devkit/pull/271)).
- Read only the session metadata head during Codex session discovery ([#269](https://github.com/codeaholicguy/ai-devkit/pull/269)).
- Bounded Gemini session discovery I/O ([#274](https://github.com/codeaholicguy/ai-devkit/pull/274)).
- Detected Gemini `session-*.jsonl` logs ([#284](https://github.com/codeaholicguy/ai-devkit/pull/284)).
- Bounded the cold-start session summary to a head and tail scan ([#272](https://github.com/codeaholicguy/ai-devkit/pull/272)).
- Added skip hooks to the Pi, Grok, and Copilot reducers so bounded scans can skip irrelevant transcripts ([#285](https://github.com/codeaholicguy/ai-devkit/pull/285)).
- Classified Codex review, cloud, and agents sessions by rollout behaviour ([#289](https://github.com/codeaholicguy/ai-devkit/pull/289)).
- Enriched only candidate PIDs and cached process start times during detection ([#277](https://github.com/codeaholicguy/ai-devkit/pull/277)).
- Detected executable paths containing spaces ([#286](https://github.com/codeaholicguy/ai-devkit/pull/286)).
- Shared process/session matching tolerance across locators ([#288](https://github.com/codeaholicguy/ai-devkit/pull/288)).
- Folded the first tail line correctly when the bounded scan starts on a line boundary ([#299](https://github.com/codeaholicguy/ai-devkit/pull/299)).
- Resolved spaced argv[0] values in AGENTS matchers ([#300](https://github.com/codeaholicguy/ai-devkit/pull/300)).
- Consumed variadic Codex `-i`/`--image` values in helper detection ([#301](https://github.com/codeaholicguy/ai-devkit/pull/301)).
- Moved the Antigravity adapter into the agent-manager provider structure ([29ee399](https://github.com/codeaholicguy/ai-devkit/commit/29ee399)).
- Moved the Kiro adapter into the agent-manager provider structure ([0ae18de](https://github.com/codeaholicguy/ai-devkit/commit/0ae18de)).
- Followed Kiro's bundled bun TUI when matching session locks ([6788bd7](https://github.com/codeaholicguy/ai-devkit/commit/6788bd7)).
- Renamed the internal `providers` structure to `harnesses` with no public API changes ([dd31803](https://github.com/codeaholicguy/ai-devkit/commit/dd31803)).
- Registered built-in harnesses from one list, exporting `createBuiltinAdapters` and `AGENT_TYPES` ([8f0a3c5](https://github.com/codeaholicguy/ai-devkit/commit/8f0a3c5)).
- Shared harness boilerplate in `harnesses/shared` ([b60631a](https://github.com/codeaholicguy/ai-devkit/commit/b60631a)).
- Added `findSessionsById` lookups for Kiro and Antigravity sessions so exact historical IDs resolve without enumerating summaries ([cc43cbe](https://github.com/codeaholicguy/ai-devkit/commit/cc43cbe)).
- Derived `StartableAgentType` from `AGENT_TYPES` ([cd8a7e7](https://github.com/codeaholicguy/ai-devkit/commit/cd8a7e7)).
- Cached Kiro and Antigravity session summaries ([532c562](https://github.com/codeaholicguy/ai-devkit/commit/532c562)).
- Released `@ai-devkit/agent-manager` 0.37.0 with this version, exporting `AGENT_TYPES`, `createBuiltinAdapters`, and the `ConversationOptions` type; the `providers` → `harnesses` rename is internal-only with no public API changes.

## [0.65.0] - 2026-09-27

- Added an OpenAI platform usage provider to `ai-devkit capacity`, resolving `OPENAI_API_KEY` or the Pi OpenAI credential and reporting today and 7-day token windows from the platform Usage API; unqueryable limits render consumption-only ([#252](https://github.com/codeaholicguy/ai-devkit/pull/252)).
- Added Claude subscription usage to `ai-devkit capacity`, reading quota windows from the local Claude login ([#251](https://github.com/codeaholicguy/ai-devkit/pull/251)).
- `ai-devkit capacity` now shows OpenAI usage from pi's OpenAI login alongside harness quotas ([#254](https://github.com/codeaholicguy/ai-devkit/pull/254)).
- Added the Kiro CLI adapter — detects running Kiro CLI agents by matching `~/.kiro/sessions/cli` lock files to session metadata and transcripts, enabling Kiro in `agent list/detail` and channels ([#115](https://github.com/codeaholicguy/ai-devkit/pull/115)).
- Added the Antigravity CLI adapter — detect, list, and inspect Google Antigravity CLI (`agy`) agents alongside Claude, Codex, Gemini, and Grok ([#133](https://github.com/codeaholicguy/ai-devkit/pull/133)).
- Resolved `agent session detail` by exact session ID instead of enumerating every provider's history (~5.8s → ~0.45s with ~1.3 GB of Codex sessions), with identical output ([e8a93ea](https://github.com/codeaholicguy/ai-devkit/commit/e8a93ea)).
- Released `@ai-devkit/agent-manager` 0.36.0 with this version, exporting `KiroAdapter`, `AntigravityCliAdapter`, and the new `getClaudeCapacityReport`/`getOpenAiCapacityReport` probes for programmatic use.

## [0.64.0] - 2026-09-24

- Added `ai-devkit agent session compact` — Jev-backed compaction of a historical session into a structured continuation artifact (durable continuation facts, memory candidates), with a new `session-compact` built-in skill ([#250](https://github.com/codeaholicguy/ai-devkit/pull/250)).
- Added `AgentManager.findSessionsById()` and the optional `AgentAdapter.findSessionsById()` hook to `@ai-devkit/agent-manager`, resolving exact historical session IDs across providers without enumerating every summary ([9684956](https://github.com/codeaholicguy/ai-devkit/commit/9684956)).
- Moved the grok adapter into the agent-manager provider structure with no public API changes ([3256cc3](https://github.com/codeaholicguy/ai-devkit/commit/3256cc3)) via `@ai-devkit/agent-manager` 0.35.0 (released with this version).

## [0.63.0] - 2026-09-23

- Redesigned the `capacity` command output into a single per-quota table with usage bars, threshold colors, humanized reset times (`in 4h 40m · 20:25`), and `used/total` amounts instead of duplicated window summaries with truncated ISO timestamps ([3c65af7](https://github.com/codeaholicguy/ai-devkit/commit/3c65af7)).
- Split capacity identity into harness and provider (`codex | OpenAI`, `pi | z.ai`) via a new `harness` field on `CapacityReport`; the Codex probe now reports `provider: "openai"` ([3c65af7](https://github.com/codeaholicguy/ai-devkit/commit/3c65af7)).
- `ai-devkit capacity` without arguments now probes every supported provider and renders one Harness/Provider/Status table; `--json` emits a single object for one provider and an array for many, and per-provider probe failures warn instead of aborting the whole listing ([3c65af7](https://github.com/codeaholicguy/ai-devkit/commit/3c65af7)).
- Added global z.ai usage limits to `ai-devkit capacity` through a new `getZaiCapacityReport` probe in `@ai-devkit/agent-manager` ([4ea4868](https://github.com/codeaholicguy/ai-devkit/commit/4ea4868)).
- [d58171c](https://github.com/codeaholicguy/ai-devkit/pull/243) Added shared UI formatting utilities (pluralization, status labels, time formatting) reused across CLI commands.
- [20e909b](https://github.com/codeaholicguy/ai-devkit/pull/245) Clarified agent list and detail rendering.
- [e5043dd](https://github.com/codeaholicguy/ai-devkit/pull/246) Polished channel status rendering.
- [c8d29ba](https://github.com/codeaholicguy/ai-devkit/pull/244) Aligned status output with the visible checks.
- [6103e40](https://github.com/codeaholicguy/ai-devkit/pull/247) Refreshed lint human output.
- [0383f02](https://github.com/codeaholicguy/ai-devkit/pull/248) Aligned skill result rendering.
- [325ce86](https://github.com/codeaholicguy/ai-devkit/pull/242) Capitalized memory `--table` headers and shortened the UUID column.
- [f6da095](https://github.com/codeaholicguy/ai-devkit/pull/249) Standardized flow success output.
- Moved the opencode adapter into the agent-manager provider structure with no public API changes ([f34a9a3](https://github.com/codeaholicguy/ai-devkit/commit/f34a9a3)) via `@ai-devkit/agent-manager` 0.34.0 (released with this version).

## [0.62.2] - 2026-09-14

- [7af9864](https://github.com/codeaholicguy/ai-devkit/commit/7af9864) Fixed agent status losing registry routing when the agent list is refreshed, and cleaned up opencode process listeners on stop ([1a3a002](https://github.com/codeaholicguy/ai-devkit/commit/1a3a002)) via `@ai-devkit/agent-manager` 0.33.1 (pinned in this release; also moves the copilot and gemini adapters into the provider structure with no public API changes).
- Re-pinned `@ai-devkit/memory` to 0.20.1 and `@ai-devkit/channel-connector` to 0.13.4 — parity patch releases with no functional changes (tooling/format only).
- Published previously unreleased package versions and added their missing publish workflows: `@ai-devkit/task-manager` 0.4.0 (WAL concurrency fix, #206), `@ai-devkit/memory-dashboard` 0.1.3, `@ai-devkit/pi-session-tracker` 0.1.1.
- Clarified the Telegram channel authorization flow in the remote skill docs ([26fff09](https://github.com/codeaholicguy/ai-devkit/commit/26fff09)) and added a release smoke-test script plus a Codex plugin build script.

## [0.62.1] - 2026-09-11

- Fixed the published package composition: 0.62.0 shipped importing `AGENT_RUNTIME_PROVIDERS` and other exports from `@ai-devkit/agent-manager` 0.33.0 while pinning 0.32.0, breaking fresh installs. 0.62.1 pins `@ai-devkit/agent-manager` 0.33.0 (published with this release). 0.62.0 has been removed from npm.

## [0.62.0] - 2026-09-11 — yanked (broken dependency pin)


- [5941ca5](https://github.com/codeaholicguy/ai-devkit/pull/215) Added local folder skill registries.
- [c661165](https://github.com/codeaholicguy/ai-devkit/pull/216) Reorganized CLI skill services.
- [dafaedb](https://github.com/codeaholicguy/ai-devkit/pull/217) Moved the skill UI out of services.
- [45b76a9](https://github.com/codeaholicguy/ai-devkit/commit/45b76a9a0cce9d8835f359053b8a88cd094256d4) Moved the Codex adapter into the agent-manager provider structure.
- [1a858a4](https://github.com/codeaholicguy/ai-devkit/commit/1a858a4b16e2f1649868daa371429441c3aca2f6) Moved the Pi adapter into the agent-manager provider structure.
- [b4d2b8f](https://github.com/codeaholicguy/ai-devkit/commit/b4d2b8f9fa6a3b62ab1d9c1be20c463d2809566b) Updated the license copyright year and owner.
- [033c4ef](https://github.com/codeaholicguy/ai-devkit/pull/232) Added the Herdr agent runtime.

## [0.61.0] - 2026-09-05

- [7ad2afb](https://github.com/codeaholicguy/ai-devkit/pull/213) Show tmux guidance after setup output as next steps.
- [1547913](https://github.com/codeaholicguy/ai-devkit/pull/214) Fetch the built-in skills list from a remote manifest so new built-ins can ship without a CLI release, with an embedded fallback for offline use.

## [0.60.0] - 2026-09-03

- [d105b57](https://github.com/codeaholicguy/ai-devkit/pull/212) Reduced hybrid semantic noise with a 0.50 cosine floor for semantic-only results and a tighter RRF constant (60 to 10), preserving the full recall gain: judged irrelevant top-3 results fell from 4.7% to 2.5%, known-bad results from 6 to 3, and hit@3 remained 97%.

## [0.59.0] - 2026-09-02

- [f077fa1](https://github.com/codeaholicguy/ai-devkit/pull/191) Added a read-only tmux prerequisite check to setup and platform-aware installation hints to managed agent startup.
- [20d799f](https://github.com/codeaholicguy/ai-devkit/pull/209) Reorganized the memory package into domain, repository, semantic, and service layers.
- [8e65a5d](https://github.com/codeaholicguy/ai-devkit/pull/210) Added optional You.com search integration to the skill registry.
- [0d14c87](https://github.com/codeaholicguy/ai-devkit/pull/211) Added adapter readiness checks to agent status reporting.

## [0.58.0] - 2026-09-01

- [6d4fdc1](https://github.com/codeaholicguy/ai-devkit/pull/208) Added opt-in hybrid semantic memory search with embedding storage, maintenance, and CLI configuration.

## [0.57.1] - 2026-08-31

- Pinned `@ai-devkit/memory` to 0.17.0 so CLI installs include the database WAL concurrency fix (#206).

## [0.57.0] - 2026-08-31

- [0f2d731](https://github.com/codeaholicguy/ai-devkit/pull/206) Made WAL setup concurrency-safe across packages so concurrent memory store and CLI processes no longer hit database-locked errors at startup.

## [0.56.0] - 2026-08-28

- [0039ac7](https://github.com/codeaholicguy/ai-devkit/commit/0039ac7b23961facddff775623e5626103175473) Added the MIT license.
- [7d66b48](https://github.com/codeaholicguy/ai-devkit/pull/201) Aligned onboarding docs with the setup-then-init flow.
- [2b7dd5e](https://github.com/codeaholicguy/ai-devkit/pull/169) Added pi print mode.
- [06bb8b9](https://github.com/codeaholicguy/ai-devkit/pull/203) Prepared skill registries once per CLI run.
- [4103bd5](https://github.com/codeaholicguy/ai-devkit/pull/202) Completed the init flow with a shared project application service.

## [0.55.0] - 2026-08-23

- [7f33392](https://github.com/codeaholicguy/ai-devkit/pull/196) Removed the skill registry.
- [7dbcc09](https://github.com/codeaholicguy/ai-devkit/pull/147) Added the provider capacity command.

## [0.54.0] - 2026-08-21

- [8284e76](https://github.com/codeaholicguy/ai-devkit/pull/194) Indexed cached registry skills.

## [0.53.0] - 2026-08-21

- [4ac8fa2](https://github.com/codeaholicguy/ai-devkit/pull/175) Expanded the agent CLI web reference.
- [5192336](https://github.com/codeaholicguy/ai-devkit/pull/176) Documented console controls and agent types.
- [5ac70fb](https://github.com/codeaholicguy/ai-devkit/pull/178) Aligned the built-in skill catalog.
- [b5a2bce](https://github.com/codeaholicguy/ai-devkit/pull/179) Corrected the structured debug skill name in docs.
- [74ff63d](https://github.com/codeaholicguy/ai-devkit/pull/180) Expanded send wait adapter coverage.
- [4c6ec2c](https://github.com/codeaholicguy/ai-devkit/pull/181) Clarified channel provider behavior.
- [4233e1c](https://github.com/codeaholicguy/ai-devkit/pull/182) Clarified init overwrite behavior.
- [c8a1fee](https://github.com/codeaholicguy/ai-devkit/pull/183) Listed first-party plugins in docs.
- [4b15897](https://github.com/codeaholicguy/ai-devkit/pull/184) Refreshed the skill management roadmap.
- [870529b](https://github.com/codeaholicguy/ai-devkit/pull/185) Completed the agent management roadmap.
- [0d85d5b](https://github.com/codeaholicguy/ai-devkit/pull/187) Updated hooks and memory roadmaps.
- [c6c2c70](https://github.com/codeaholicguy/ai-devkit/pull/188) Surfaced durable task tracking in docs.
- [4f3afbf](https://github.com/codeaholicguy/ai-devkit/pull/177) Generalized console channel guidance.
- [70becde](https://github.com/codeaholicguy/ai-devkit/pull/186) Refined the CLI enhancements roadmap.
- [db7a762](https://github.com/codeaholicguy/ai-devkit/commit/db7a762daa1faf31323619bb5682f14157433c67) Added the refactor skill.
- [44f47ef](https://github.com/codeaholicguy/ai-devkit/commit/44f47ef602702033518ab6874b27978c49ea2be0) Tightened refactor skill guidance.
- [43e2ca9](https://github.com/codeaholicguy/ai-devkit/commit/43e2ca9c744ea461c6a05fdd41c0518c963d02fd) Simplified the refactor skill.
- [4ee608c](https://github.com/codeaholicguy/ai-devkit/pull/174) Stored durable agents in `agents.db`.
- [95674c9](https://github.com/codeaholicguy/ai-devkit/pull/189) Reorganized channel provider adapters.
- [dabf19f](https://github.com/codeaholicguy/ai-devkit/pull/190) Renamed the durable agent start mode.
- [8c1e490](https://github.com/codeaholicguy/ai-devkit/pull/192) Preferred current Codex sessions in the agent manager.
- [9dced35](https://github.com/codeaholicguy/ai-devkit/pull/193) Added a scroll-safe `working` animation to the running agent's console preview, with a `TERM=dumb` ASCII fallback.

## [0.52.0] - 2026-08-18

- [4690e3e](https://github.com/codeaholicguy/ai-devkit/pull/172) Simplified obsolete test cleanup guidance in the simplify-implementation skill.
- [7b711bd](https://github.com/codeaholicguy/ai-devkit/pull/171) Documented building workspace artifacts before full gates and commit hooks.
- [b9c0603](https://github.com/codeaholicguy/ai-devkit/pull/170) Rendered inline HTML inside Telegram list items.
- [363682f](https://github.com/codeaholicguy/ai-devkit/pull/167) Added agent pinning in the console list.
- [1f62bfc](https://github.com/codeaholicguy/ai-devkit/pull/168) Added agent name filtering in the console.

## [0.51.0] - 2026-08-16

- [5d9dc3f](https://github.com/codeaholicguy/ai-devkit/pull/166) Rendered Markdown in the agent console preview pane.
- [1ad381b](https://github.com/codeaholicguy/ai-devkit/commit/1ad381b0dabdb8992ccf1ee8d7b4f9f9cd3a82a2) Updated package audit lockfile metadata.

## [0.50.1] - 2026-08-15

- [b3dd3b9](https://github.com/codeaholicguy/ai-devkit/pull/164) Treated only ESRCH errors as definitive process death in the agent manager.
- [bea4e9d](https://github.com/codeaholicguy/ai-devkit/pull/161) Reduced agent registry refresh writes.

## [0.50.0] - 2026-08-14

- [ab2a6a3](https://github.com/codeaholicguy/ai-devkit/commit/ab2a6a343133d0df2f6ee5aa0c9e813dd58ae5cc) Added agent modes to CLI agent listings.
- [3dc4ea6](https://github.com/codeaholicguy/ai-devkit/commit/3dc4ea6d23f77345a78e5a782237d66823d38517) Kept CLI agent list rows on one line.
- [ef0184f](https://github.com/codeaholicguy/ai-devkit/pull/156) Memoized console preview rows to improve rendering performance.
- [8864553](https://github.com/codeaholicguy/ai-devkit/pull/157) Isolated console message input state to reduce rerenders.
- [d84a53c](https://github.com/codeaholicguy/ai-devkit/pull/158) Split console state into focused contexts.
- [051b941](https://github.com/codeaholicguy/ai-devkit/pull/159) Shared asynchronous process snapshots in the agent manager.

## [0.49.1] - 2026-08-14

- [ad40b7e](https://github.com/codeaholicguy/ai-devkit/pull/154) Clarified agent console preview formatting and improved rendering performance.
- [7787f3e](https://github.com/codeaholicguy/ai-devkit/pull/153) Stored the agent registry in SQLite.

## [0.49.0] - 2026-08-13

- [9593d83](https://github.com/codeaholicguy/ai-devkit/pull/149) Fixed Codex session message parsing in the agent manager.
- [a5a124f](https://github.com/codeaholicguy/ai-devkit/pull/152) Added the `skill add-registry` CLI command.

## [0.48.0] - 2026-08-12

- [122d8dd](https://github.com/codeaholicguy/ai-devkit/commit/122d8dd69f93e12f5b9ddae51e6c2128f0bce9ea) Simplified the task manager README.
- [7628b9e](https://github.com/codeaholicguy/ai-devkit/commit/7628b9ecc1e1480d2d041d9d6cdda0506c2f0bd6) Added task names to tracing.
- [1ed5d9a](https://github.com/codeaholicguy/ai-devkit/pull/136) Added memory list display to the agent console.
- [4524973](https://github.com/codeaholicguy/ai-devkit/pull/135) Added a focusable scrollable detail/chat pane with the `v` shortcut.
- [15b09d2](https://github.com/codeaholicguy/ai-devkit/pull/139) Fixed invalid YAML frontmatter in the `agent-orchestration` skill metadata.
- [5bfd467](https://github.com/codeaholicguy/ai-devkit/commit/5bfd467c29f63dc8d73c0b8c582776a269c1d591) Added the brainstorm skill.
- [7ee6def](https://github.com/codeaholicguy/ai-devkit/pull/141) Fixed init template composition with built-in skills.
- [85fb872](https://github.com/codeaholicguy/ai-devkit/pull/140) Fixed agent detection at tmux pane PID.
- [2126c04](https://github.com/codeaholicguy/ai-devkit/pull/143) Added CLI listing for globally installed skills.
- [f231c06](https://github.com/codeaholicguy/ai-devkit/pull/142) Added support for removing globally installed skills.
- [2c01e03](https://github.com/codeaholicguy/ai-devkit/pull/144) Added the Slack Socket Mode channel connector.
- [72a6c37](https://github.com/codeaholicguy/ai-devkit/pull/146) Added durable Claude print mode for agents.

## [0.47.0] - 2026-07-02

- [941fabf](https://github.com/codeaholicguy/ai-devkit/pull/130) Added Grok environment skills support.
- [4206681](https://github.com/codeaholicguy/ai-devkit/pull/129) Added the Grok Build CLI adapter.
- [aa972da](https://github.com/codeaholicguy/ai-devkit/pull/134) Added Antigravity CLI environment support.
- [fbf4bf7](https://github.com/codeaholicguy/ai-devkit/pull/132) Added the durable task system with append-only event history.
- [8ecb865](https://github.com/codeaholicguy/ai-devkit/pull/131) Added the built-in task skill for CLI-driven lifecycle/debug progress tracking.
- [5c69c3a](https://github.com/codeaholicguy/ai-devkit/commit/5c69c3a15ed52cc52935459ada80a4cded1468d9) Updated `better-sqlite3` to 12.11.1.

## [0.46.0] - 2026-06-30

- [172ef94](https://github.com/codeaholicguy/ai-devkit/pull/126) Added Claude PreToolUse forwarding to Telegram for tool invocations.
- [61a6633](https://github.com/codeaholicguy/ai-devkit/commit/61a6633c985759db812e8bccf77bfc8129253d4a) Updated the Claude Code hook configuration.
- [7fa1ff](https://github.com/codeaholicguy/ai-devkit/pull/128) Added WezTerm terminal support to agent manager.
- [70c86c9](https://github.com/codeaholicguy/ai-devkit/pull/127) Rendered Claude AskUserQuestion prompts as Telegram inline keyboards.

## [0.44.1] - 2026-06-29

- [fb66494](https://github.com/codeaholicguy/ai-devkit/pull/123) Fixed tmux send body delivery by using bracketed paste.
- [d75ab3b](https://github.com/codeaholicguy/ai-devkit/pull/125) Fixed Telegram markdown delivery by chunking messages before rendering.

## [0.44.0] - 2026-06-27

- [f7d1144](https://github.com/codeaholicguy/ai-devkit/pull/117) Fixed Telegram delivery reliability.
- [e638fdf](https://github.com/codeaholicguy/ai-devkit/pull/118) Removed `updatedAt` from new project config writes.
- [291ffdf](https://github.com/codeaholicguy/ai-devkit/pull/119) Removed the install artifact overwrite prompt.
- [76887e6](https://github.com/codeaholicguy/ai-devkit/pull/120) Added the `dev-commit` workflow skill.
- [05581dd](https://github.com/codeaholicguy/ai-devkit/pull/121) Added the `dev-pr` workflow skill.
- [e04ae44](https://github.com/codeaholicguy/ai-devkit/commit/e04ae44c2bbf842b58242f0c3e1c5c78bc1ab1d2) Installed built-in skills during agent setup.

## [0.43.0] - 2026-06-26

- [997ef2d](https://github.com/codeaholicguy/ai-devkit/commit/997ef2dce2db45acfc18217e5ab352fcdb0122f4) Added the `agent-management` built-in skill.
- [0b1cc33](https://github.com/codeaholicguy/ai-devkit/pull/116) Added the Codex session mapping hook.
- [3b5b99c](https://github.com/codeaholicguy/ai-devkit/commit/3b5b99c18053d81b910d7776a98a70c4c77620a1) Added the `agent setup` CLI command.

## [0.42.1] - 2026-06-25

- [8e5e745](https://github.com/codeaholicguy/ai-devkit/commit/8e5e74553ce483fddd5d3150c6464aad957c3930) Fixed Claude agent start timeout handling.

## [0.42.0] - 2026-06-17

- [676bd04](https://github.com/codeaholicguy/ai-devkit/commit/676bd041aa9e8f4a684b6a1dc5731af866b8abb3) Fixed `dev-lifecycle` startup guidance to list installed skills.
- [60f9270](https://github.com/codeaholicguy/ai-devkit/commit/60f92701d1e82ac4e95062678ca1ce533e1cb528) Improved the `simplify-implementation` skill guidance.
- [ad06c60](https://github.com/codeaholicguy/ai-devkit/pull/108) Added the memory dashboard plugin.
- [34d3552](https://github.com/codeaholicguy/ai-devkit/pull/112) Added CLI support for agent groups.
- [e734194](https://github.com/codeaholicguy/ai-devkit/pull/111) Fixed Codex session matching by using `session_meta` timestamps.

## [0.41.2] - 2026-06-14

- [c75d73b](https://github.com/codeaholicguy/ai-devkit/commit/c75d73bb36a5929f6b8c76f36a39e4539536743d) Split `dev-lifecycle` into orchestrated phase-specific skills.
- [12ba398](https://github.com/codeaholicguy/ai-devkit/commit/12ba398d91185dc88d71b93f6b6cbb69c2d3b81b) Added AI DevKit branding to skill metadata.
- [2deeb57](https://github.com/codeaholicguy/ai-devkit/commit/2deeb57158538c6b870a736c6638e0de9e6a47db) Updated built-in skill definitions.

## [0.41.1] - 2026-06-13

- [b0c3d45](https://github.com/codeaholicguy/ai-devkit/commit/b0c3d45e4fe167801de0764ba3263a3a2b503705) Documented Pi agent integration.
- [bd40286](https://github.com/codeaholicguy/ai-devkit/commit/bd4028603fd414d885bbf30a2ac2a9cfa104e26c) Fixed duplicate Copilot wrapper agents.
- [8a943ff](https://github.com/codeaholicguy/ai-devkit/commit/8a943ff133c86a529e581583c2151a238163f913) Fixed wrapper PID handling for Gemini and Copilot agents.

## [0.41.0] - 2026-06-13

- [ab88047](https://github.com/codeaholicguy/ai-devkit/commit/ab88047d6b27d537c2cc644597c1d8f0f97f6ec0) Added package repository metadata.
- [de3203b](https://github.com/codeaholicguy/ai-devkit/commit/de3203b9dfcf93001e64ba2600455faa1ce65f42) Added Junie CLI support.
- [807ec44](https://github.com/codeaholicguy/ai-devkit/commit/807ec447325aa5c788dae45ae9cde3786780ae84) Added Cline support.
- [1520d2f](https://github.com/codeaholicguy/ai-devkit/commit/1520d2ff2535b6b43e732e5ce29384cce8022182) Updated GitHub Copilot support.
- [aeb8a15](https://github.com/codeaholicguy/ai-devkit/commit/aeb8a15825b65506fb49dc4042f8ad189a7a9244) Added Devin support.
- [432b32f](https://github.com/codeaholicguy/ai-devkit/commit/432b32f7e160451376baaf37074d018204b9d12b) Removed unused environment context filename metadata.
- [8c1bf9e](https://github.com/codeaholicguy/ai-devkit/commit/8c1bf9e0a15d47c4171665887b4a1163a938cdf6) Removed workflow slash command support.
- [39562d2](https://github.com/codeaholicguy/ai-devkit/commit/39562d264f9485b90b48378b2f303ba283124bfe) Added Gemini project skill path support.
- [aa43342](https://github.com/codeaholicguy/ai-devkit/commit/aa43342ce81bb8cda80c2a18ae0e1146ac2604e1) Added Roo Code skills and MCP support.
- [672496a](https://github.com/codeaholicguy/ai-devkit/commit/672496a30b968b32d735101bb1fade29fdec66fb) Removed Windsurf environment support.
- [fbaef04](https://github.com/codeaholicguy/ai-devkit/commit/fbaef046bf2dfbc0c4d725abde354c5285e59f3b) Added Kilo Code skills and MCP support.
- [ce437db](https://github.com/codeaholicguy/ai-devkit/commit/ce437dba9985423522a3dfaf6085fd626f246050) Added Pi environment skills support.
- [36e4b29](https://github.com/codeaholicguy/ai-devkit/commit/36e4b29e100a27cbfefb3749fa8433ea2dc3b1fe) Added OpenCode MCP support.
- [b4bdabd](https://github.com/codeaholicguy/ai-devkit/commit/b4bdabd74b863b61dd41cd4a96d3cc58a2c8c20a) Fixed macOS terminal app process detection in agent manager.
- [8dc7f98](https://github.com/codeaholicguy/ai-devkit/commit/8dc7f988ccddd409364c1330e4cf46c0a2c6ba9e) Added Pi support to `agent start`.
- [77c0413](https://github.com/codeaholicguy/ai-devkit/commit/77c04138f2945c19a116ab47acb81aefba65ea9a) Added Copilot support to `agent start`.

## [0.40.0] - 2024-06-11

- [f0f72d0](https://github.com/codeaholicguy/ai-devkit/commit/f0f72d0a6b281a977c2630808704bd1e66c659f5) Added the Pi session tracker extension.
- [57b08bc](https://github.com/codeaholicguy/ai-devkit/pull/101) Added the Pi adapter to agent manager.
- [69fb18a](https://github.com/codeaholicguy/ai-devkit/commit/69fb18ae36d28b722850f1c9b8bf77a7aed9e281) Optimized Codex resume session lookup.
- [35d4dee](https://github.com/codeaholicguy/ai-devkit/pull/102) Added the global plugin foundation to the CLI.

## [0.39.0] - 2024-06-09

- [f9bb55c](https://github.com/codeaholicguy/ai-devkit/pull/97) Reverted the CLI startup optimization from #96.
- [74b3139](https://github.com/codeaholicguy/ai-devkit/commit/74b3139e5bdbb078698986ffb20e40751abd02aa) Added agent rename support inside the agent console.
- [1884f56](https://github.com/codeaholicguy/ai-devkit/commit/1884f56ac6f41ed8f38211012f49fccab92643f9) Upgraded project dependencies.
- [fcff530](https://github.com/codeaholicguy/ai-devkit/commit/fcff530e6c786f00b081addb5185aaccce6bd971) Migrated CLI prompts to `@inquirer/prompts`.
- [ad1ad29](https://github.com/codeaholicguy/ai-devkit/commit/ad1ad29b00877779ff8fb348e347212c04de7161) Migrated package builds to SWC.
- [c6886f5](https://github.com/codeaholicguy/ai-devkit/commit/c6886f5f4ccb2c3159abdac775aca75b9225459c) Fixed duplicate Gemini wrapper processes in agent discovery.
- [0038cc5](https://github.com/codeaholicguy/ai-devkit/pull/98) Added channel controls to the agent console.
- [2314ac9](https://github.com/codeaholicguy/ai-devkit/commit/2314ac9e032361104ef9f579fa1e9976adae0ca2) Added the `agent-communication` skill.
- [1dfe1fe](https://github.com/codeaholicguy/ai-devkit/commit/1dfe1feca3059f7aa1fbf98ac5ac59a21679974b) Updated documentation for the channel daemon option.
- [b596aca](https://github.com/codeaholicguy/ai-devkit/commit/b596aca59bf057ee5ce18ba01eb5ad86d03563c9) Added the agent console guide.
- [9a6d2b0](https://github.com/codeaholicguy/ai-devkit/commit/9a6d2b0c799c2d4bd32843973e3c7c4b59b9a796) Refreshed project documentation.
- [0e746d8](https://github.com/codeaholicguy/ai-devkit/commit/0e746d8917f574cea877cc0a6ecb744386ed633d) Fixed resumed Codex session matching.
- [e795edf](https://github.com/codeaholicguy/ai-devkit/pull/100) Added a Copilot adapter to agent manager.
- [ec2ca1e](https://github.com/codeaholicguy/ai-devkit/commit/ec2ca1eeb0fc1ddf6c19658267edb80e5064d414) Added the changelog skill.

## [0.38.0] - 2026-06-02

### Added

- **Agent Console Help Pane** - Added a help pane to `ai-devkit agent console` with context-aware keyboard shortcuts and layout support for toggling help while preserving existing console workflows.
- **TUI Design System** - Added shared TUI design-system components and tokens for panels, section titles, key hints, spacing, borders, and colors, and updated the agent console to use them consistently.
- **CLI Startup Benchmark** - Added a CLI startup benchmark utility, benchmark tests, and maintainer documentation for validating top-level command startup performance.

### Changed

- **CLI Startup Performance** - Optimized `ai-devkit` startup by handling version/help output through a lightweight command manifest and lazy-loading Commander plus selected command modules only when needed (#96).

## [0.37.0] - 2026-06-01

### Added

- **Agent Console Start** - Added an in-console start-agent workspace to `ai-devkit agent console`, allowing users to press `s`, choose an agent type, edit the generated name and working directory, start the agent through `agent start`, and refresh the agent list without leaving the TUI (#93).
- **Agent Console Kill** - Added `agent kill <name>` and uppercase `K` support in `ai-devkit agent console` with a confirmation dialog, process termination, managed tmux session cleanup, and refreshed console state after successful kills (#94).

## [0.36.0] - 2026-05-31

### Added

- **Managed Agent Start** - Added `ai-devkit agent start` to launch named agents in managed tmux sessions with `--type`, `--name`, and `--cwd` options, PID polling, stale session cleanup, and registry tracking (#90).
- **Agent Rename** - Added `ai-devkit agent rename <current-name> <new-name>` to rename live registry entries with validation and conflict handling (#92).

### Changed

- **Agent Registry Synchronization** - Agent discovery now mirrors live Codex and Gemini CLI sessions into the registry so running agents stay available for list/detail/send workflows even when started outside `agent start` (#91).
- **Agent List Project Column** - Updated `ai-devkit agent list` to show the project name instead of the full working directory for a more compact running-agent table.
- **Dev Lifecycle Guidance** - Enhanced the `dev-lifecycle` skill's test-planning and implementation-log guidance.

### Fixed

- **Claude Code Status Detection** - Fixed Claude Code sessions being reported with unknown status by improving session parsing for meaningful conversation entries and interrupted requests.

## [0.35.0] - 2026-05-28

### Added

- **Agent Console** - New `ai-devkit agent console` command that launches a live multi-agent terminal UI (TUI) with an agent list pane, conversation preview, chat input, and status footer for monitoring and interacting with multiple running agents simultaneously (#88).

### Changed

- **ESM Migration** - Converted all packages (`cli`, `agent-manager`, `channel-connector`, `memory`) from CommonJS to ES Modules, migrated the test runner from Jest to Vitest, and upgraded project dependencies (#87).
- **Dev Lifecycle Clarification Contract** - Tightened the clarification requirements in the `dev-lifecycle` skill's `SKILL.md` and updated `new-requirement`, `review-design`, and `review-requirements` references; improved the `check-status.sh` script.

## [0.34.0] - 2026-05-25

### Added

- Added `ai-devkit docs init-feature <name>` to initialize date-prefixed feature docs for configured phases using the current local date, with optional `--json` output for agents and scripts.
- Added lint support for date-prefixed feature docs while preserving compatibility with legacy `feature-{name}.md` docs.

### Changed

- Updated lifecycle command templates and the `dev-lifecycle` skill to initialize feature docs through `docs init-feature` and reference latest matching `YYYY-MM-DD-feature-{name}.md` docs.

## [0.33.0] - 2026-05-24

### Added

- `ai-devkit agent session detail` now shows detailed historical session information and conversation history, with `--json`, `--type`, `--full`, `--tail`, and `--verbose` options.
- `ai-devkit channel connect telegram --name <name>` now supports multiple named Telegram channel configurations, including duplicate-token protection and persisted authorized chat IDs.
- `ai-devkit channel start <name> --agent <name> --daemon` can run channel bridges in the background, with bridge process tracking, log paths, status reporting, and `ai-devkit channel stop [name]` support.

### Changed

- `ai-devkit channel list` and `ai-devkit channel status` now show authorization and live bridge state for configured channels.

## [0.32.0] - 2026-05-22

### Added

- `ai-devkit agent send --wait` now supports `--stdin` and piped input, allowing automation scripts to pass prompts without a positional message argument.
- `ai-devkit agent send --wait` now supports `--timeout <milliseconds>` to configure the maximum wait time for an agent response.
- `ai-devkit agent send --wait --json` now emits structured JSON with target metadata, the prompt, captured response messages, elapsed time, and final status.
- Added documentation and FAQ content for automating programmatic agent calls with `agent send --wait`.

### Changed

- Refreshed README, package descriptions, and web documentation copy to better explain AI DevKit workflows, supported agents, memory, channels, and agent-manager usage.

## [0.31.0] - 2026-05-16

### Added

- `ai-devkit agent send` now accepts `--wait` to block until the target agent returns a new assistant response, polling the session transcript and printing the captured output on stdout while keeping status/warning logs on stderr (https://github.com/codeaholicguy/ai-devkit/pull/83).

## [0.30.0] - 2026-05-14

### Added

- **OpenCode Agent Adapter** - Added `OpenCodeAdapter` to `agent-manager` so `ai-devkit agent` commands can discover, inspect, and control running OpenCode sessions.
- **HTML Artifact in `document-code` Skill** - The `document-code` skill now offers an HTML artifact alongside its markdown output.

### Fixed

- **Claude Code PID-File Live Status** - `agent-manager` now prefers the PID-file live status when resolving Claude Code agent state, improving accuracy of `agent list` output.
- **Claude Code Lossy Project Dir Encoding** - `agent-manager` now matches Claude Code's lossy project directory encoding when resolving session paths, fixing session discovery for paths that Claude Code re-encodes.

## [0.29.0] - 2026-05-11

### Added

- **Non-interactive `init`** - `ai-devkit init` now accepts `-y, --yes` to run without prompts (required for agent/CI contexts where stdin is not a TTY). Without a template, `--yes` requires `-e <env>` and one of `-a`/`-p`, otherwise it exits non-zero with a clear message instead of hanging on a checkbox prompt.
- **`init --overwrite` flag** - When combined with `--yes`, `--overwrite` overwrites existing environments and phase files; the default under `--yes` is to skip them, matching the `install --overwrite` convention.
- **Telegram Markdown Rendering** - `channel-connector`'s Telegram adapter now renders Markdown to Telegram-flavored HTML with an automatic plain-text fallback when Telegram rejects the formatted payload.
- **Channel Polling Diagnostics** - The `channel` command now surfaces polling-loop errors and emits diagnostic logs to help debug long-running channel sessions.

### Changed

- **Dev Lifecycle Bootstrap** - The `dev-lifecycle` skill's prerequisite step now invokes `ai-devkit init -a -e claude --built-in --yes` so agents (e.g., OpenCode in a fresh worktree) cannot block on interactive prompts when `.ai-devkit.json` is missing.
- **Renamed `debug` Skill to `dev-debug`** - The `debug` skill has been renamed to `dev-debug` across the registry, templates, and docs to clarify its purpose.
- **Renamed `capture-knowledge` Skill to `document-code`** - The `capture-knowledge` skill has been renamed to `document-code` across the registry, templates, and docs to better reflect its purpose.
- **Built-in Skills Updated** - Updated the CLI's built-in skill list to reflect the `dev-debug` and `document-code` renames.

### Fixed

- **Resumed Claude Session Matching** - `agent-manager` now matches resumed Claude Code sessions by parsing the `--resume <uuid>` argument, fixing detection of sessions started via `claude --resume`.

## [0.28.0] - 2026-05-09

### Added

- **Agent Sessions Command** - New `ai-devkit agent sessions` command to list historical agent sessions (#79).
- **Security Review Skill** - Added new `security-review` skill for security-focused review workflows.
- **Playwright CLI Skill** - Added Playwright CLI entry to the skills registry.
- **Google Skills Repository** - Added Google skills repository to `registry.json`.

### Changed

- **Strip Claude Code Tag** - `agent-manager` now strips the Claude Code tag from session output.
- **Dev Lifecycle Execute Phase** - Improved the dev-lifecycle skill's execute phase guidance.
- **Branding Updates** - Updated branding across CLI command templates, command files, and skills.

### Fixed

- **AppleScript Escape Utility** - Added an AppleScript escape utility in `agent-manager` to handle quoting safely.
- **Native FS Session Finding** - Switched `agent-manager` session finding to use native `fs` instead of shelling out via `exec`.

## [0.27.0] - 2026-04-25

### Fixed

- **Check Status Path Traversal** - Validated `FEATURE` argument in `check-status.sh` to prevent path traversal (#66).
- **Shell Injection in TerminalFocusManager** - Fixed `execAsync` calls to use array arguments instead of string interpolation, preventing potential shell injection.

### Changed

- **SkillManager Refactor** - Split `SkillManager` into dedicated `SkillIndex` and `SkillRegistry` modules for better separation of concerns.
- **ClaudeCodeAdapter Refactor** - Extracted session parsing logic from `ClaudeCodeAdapter` into a standalone `ClaudeSessionParser` utility.
- **Centralized Error Handling** - Added `withErrorHandler` utility for consistent error handling across CLI commands (`agent`, `channel`, `memory`, `skill`).
- **AgentManager getAdapter** - Added `getAdapter()` method to `AgentManager`, reducing adapter resolution duplication in CLI commands.
- **Standardized Error Types** - Updated all try-catch blocks to use `unknown` error type for type safety.
- **Environment Code Consistency** - Renamed environment code references for consistency across CLI (`init`, `Config`, `EnvironmentSelector`, `TemplateManager`).
- **Code Cleanup** - Removed stray `console.log` statements, cleaned up tests, and added `.editorconfig`.

## [0.26.0] - 2026-04-22

### Added

- **Gemini CLI Agent Adapter** - Added `GeminiCliAdapter` to the agent manager so `ai-devkit agent list` and `ai-devkit agent detail` can discover and inspect running Gemini CLI sessions, with process detection, session discovery via `projectHash` matching, and content normalization for Gemini's polymorphic message format (#70).
- **Gemini CLI Channel Support** - Added `GeminiCliAdapter` to the `channel` command for Gemini CLI channel operations.

### Fixed

- **Shell Injection Prevention** - Hardened git utility functions against shell injection.
- **Skill Path Validation** - Added validation for skill paths to prevent invalid path traversal in `SkillManager`.

### Changed

- **Removed Redundant Commands** - Cleaned up duplicate command templates (`capture-knowledge`, `debug`, `simplify-implementation`) from both root `commands/` and `packages/cli/templates/commands/`.

## [0.25.0] - 2026-04-21

### Fixed

- **Agent Manager Terminal.app Detection** - Fixed Terminal.app detection in the agent manager.
- **Agent Manager iTerm Sending** - Fixed sending input to agents in iTerm.

## [0.24.0] - 2026-04-18

### Changed

- **Flat Config Structure** - Moved `registries` and `skills` to top-level fields in project, global, and template configs. Previously `registries` was nested under `skills` (`skills.registries`); now both `registries` and `skills` sit at the same level for consistency across all config contexts.
- **Template Registries Support** - Init templates can now declare custom `registries` that get saved to the project config during `ai-devkit init --template`.
- **Shared Registry Filter** - Extracted duplicate registry-filtering logic from `ConfigManager` and `GlobalConfigManager` into a shared `filterStringRecord()` helper.
- **Removed Dead Code** - Removed unused `getInstalledSkills()` method, `normalizeSkillsConfig()` method, `SkillsConfig` interface, and `SkillRegistriesConfig` interface.

### Breaking Changes

- The `skills` field in `.ai-devkit.json` is now always a plain array of `{ registry, name }` objects. The previous object format (`{ registries: {...}, installed: [...] }`) is no longer supported.
- The global config (`~/.ai-devkit/.ai-devkit.json`) now uses a top-level `registries` field instead of `skills.registries`.

## [0.23.1] - 2026-04-17

### Fixed

- **Skill Remove Config Cleanup** - Fixed `skill remove` not removing the skill entry from `.ai-devkit.json`.
- **Install Update Guard** - Fixed install service updating config when there are no successful installs.
- **Install Skills Update Guard** - Fixed install service including skills in the update object when there are no successful skills.
- **Install Skills Object Format** - Fixed `install` failing when the `skills` field in config is an object with an `installed` array rather than a plain array.

## [0.23.0] - 2026-04-17

### Added

- **MCP Server Config Standardization** - Added `mcpServers` support to `init` and `install` flows with environment-specific generators (`ClaudeCodeMcpGenerator`, `CodexMcpGenerator`) for standardized MCP server config across AI agents (#61).
- **Channel Debug Flag** - Added `--debug` flag to the `channel` command for verbose debugging output.

### Fixed

- **Memory MCP Tool Names** - Renamed MCP tool names from dot-separated (`memory.storeKnowledge`) to underscore-separated (`memory_storeKnowledge`, `memory_updateKnowledge`, `memory_searchKnowledge`) to comply with strict MCP client naming regex `^[a-zA-Z0-9_-]{1,64}$`; backward-compat aliases retained for existing users (#59).
- **Skill Add With No Environments** - Fixed `skill add` crashing when no environments are defined in config.
- **Config addSkill Crash** - Fixed `addSkill()` crashing when the `skills` field is an object containing a `registries` key rather than an array.

## [0.22.0] - 2026-04-12

### Added

- **Channel Connector Package** - Added new `@ai-devkit/channel-connector` package with channel management, config storage, and Telegram adapter support, plus CLI commands for channel operations (#53).
- **Channel Connector Release Workflow** - Added publish workflow and package ignore rules for releasing the channel connector package.
- **Codex Plugin Config** - Added `.codex-plugin/plugin.json` configuration.
- **Dev Lifecycle Guide** - Added web documentation for the dev-lifecycle skill.
- **Shopify Toolkit Registry Entry** - Added the Shopify toolkit skill to the registry.
- **Git Hooks** - Added Husky `pre-commit` and `pre-push` hooks.

### Changed

- **Memory Skill Workflow** - Improved the memory skill workflow and updated the OpenAI agent configuration used by the skill.
- **Dev Lifecycle Brainstorming** - Updated the dev-lifecycle `new-requirement` guidance to include brainstorming refinements.
- **Code Review Guidance** - Refreshed code review instructions across command templates and dev-lifecycle references.
- **CLI Environment Support** - Added Amp Code environment configuration support and updated related CLI expectations.

## [0.21.1] - 2026-04-04

### Fixed

- **Interactive Skill Add Parsing** - Fixed `ai-devkit skill add <registry>` so it no longer requires `skill-name` and can open the interactive skill selection flow.

## [0.21.0] - 2026-04-04

### Added

- **Interactive Skill Selection** - `ai-devkit skill add` can now present an interactive multi-select flow when adding skills from a registry (#51).
- **Memory DB Path Configuration** - Added support for configuring a project-specific memory database path and using it in CLI and memory API flows (#50).
- **Senior Engineer Skills** - Added `verify` and `tdd` skills and included them in the `senior-engineer` template.
- **Targeted Global Skill Install Prompt** - Added environment-aware prompting to support targeted global skill installation.
- **E2E Coverage** - Added end-to-end test coverage for the new memory database path configuration flow.

### Changed

- **Skill Guidance** - Updated memory skill instructions and refreshed skill red-flag guidance.
- **Bundled Skills Data** - Added new bundled skills and updated skill registry metadata.
- **E2E Test Maintenance** - Cleaned up the end-to-end test suite for the new CLI flows.

### Fixed

- **Ora Compatibility** - Fixed the `ora` dependency/version issue.

## [0.20.1] - 2026-03-13

### Added

- **Agent Orchestration Skill** - New `agent-orchestration` skill for coordinating multi-agent workflows, including OpenAI agent configuration.

### Changed

- **TTY Writer** - Fixed sending enter separately for more reliable agent input delivery.
- **Dependency Updates** - Upgraded project dependencies.
- **Analytics Config** - Disabled Nx analytics in project configuration.

## [0.20.0] - 2026-03-12

### Added

- **Agent Detail Command** - New `ai-devkit agent detail --id <name>` command to inspect running agent conversations (#49).
- **Skill Registry** - Added `samber/cc-skills-golang` skill repository.

### Changed

- **Agent Identifier** - Updated agent identifier; removed `slug` field from `AgentInfo` in favor of simplified name-based matching.

## [0.19.0] - 2026-03-11

### Added

- **Agent List CWD** - Agent list command now displays the current working directory for each running agent (#47).
- **Clarification & Brainstorming Loop** - Added clarification and brainstorming loop to `review-design` and `review-requirements` commands.

### Changed

- **Generalized Session Mapping** - Refactored process-to-session mapping into shared utilities (`matching`, `session`, `process`) used by both Claude Code and Codex adapters, replacing adapter-specific implementations (#45).
- **Claude Sessions PID Matching** - Updated Claude Code session matching for more reliable PID-based detection (#48).

## [0.18.0] - 2026-03-10

### Added

- **Custom Docs Directory** - Added support for configuring a custom AI documentation directory via `paths.docs` and `ai-devkit init --docs-dir <path>`.

### Changed

- **Claude Code Adapter** - Reimplemented Claude Code session matching to use process start times, bounded session scanning, and direct session-based summaries for more reliable agent detection.
- **Node.js Requirement** - Updated the minimum supported Node.js version to `20.20.0`.

### Fixed

- **Codex Cross-Repo Matching** - Prevented Codex agent session matching from incorrectly attaching sessions across repositories.
- **Git Passphrase Prompts** - Fixed skill registry git operations so passphrase input works correctly during clone and update flows.

## [0.17.0] - 2026-03-09

### Added

- **Agent Send Command** - New `ai-devkit agent send` command for sending input to running agents via TTY writer.
- **Agent Type Display** - Agent list now shows agent type (e.g., Claude Code, Codex) in the listing output.

### Changed

- **Worktrees Location** - Updated dev-lifecycle skill worktree setup references.

## [0.16.0] - 2026-02-27

### Added

- **Codex Adapter** - Added Codex adapter support.
- **Agent Manager Package** - Added standalone `@ai-devkit/agent-manager` package.

### Changed

- **CLI Agent Migration** - Migrated `agent` command to `@ai-devkit/agent-manager`.
- **Skill Registry Priority** - Updated skill registry priority handling.
- **Init/Install Templates** - Stopped copying context templates during `init`/`install`.
- **Version Output Source** - `--version` now uses package version output.
- **Documentation** - Updated docs and improved web agent setup guide with template-based init.
- **Project Templates** - Added and updated templates used across setup flows.
- **Install Validation** - Added install smoke-test updates for `ai-devkit install`.

### Fixed

- **Agent List Display** - Kept the `working-on` column to one line in agent list output.
- **Claude PID Session Mapping** - Prefer exact history cwd for Claude pid-session mapping.
- **Config Manager Phase Handling** - Guarded missing phases in config manager.
- **Docs Typos/Troubleshooting** - Fixed typo and added Codex sandbox `npx` troubleshooting FAQ.

## [0.15.0] - 2026-02-24

### Added

- **Install Command** - Added `ai-devkit install` to apply project configuration from `.ai-devkit.json`
  - Supports `--config <path>` for custom config file locations
  - Supports `--overwrite` for non-interactive full overwrite mode
  - Installs environments, phases, and skills in a single run with summary output

## [0.14.0] - 2026-02-21

### Changed
- **Dependency Updates** - Upgraded `better-sqlite3`

## [0.13.0] - 2026-02-20

### Added

- **Lint Command** - Added `ai-devkit lint` command support
- **Template Mode for Init** - Added init template mode with YAML/JSON support
- **Memory Update Command** - Added `ai-devkit memory update` for modifying knowledge items by ID
- **New Skills** - Added `capture-knowledge`, `simplify-implementation` and
  `technical-writer` skills
- **Plugin Support** - Added `.claude-plugin` and `.cursor-plugin` integration files

### Changed

- **Dev Lifecycle Workflows** - Refactored worktree setup and new-requirement flow
- **Lifecycle Documentation** - Updated docs to require feature worktrees and make bootstrap language-agnostic
- **Web Docs Navigation** - Added linkable anchors for documentation section headings
- **Command Templates** - Updated CLI command templates
- **Skill Registry Handling** - Refresh cached skill registry automatically on `skill add`
- **Documentation Updates** - Refreshed README and development docs for current CLI behavior

### Fixed

- **Memory Test Stability** - Fixed flaky `updated_at` timestamp test in memory module

## [0.12.0] - 2026-02-17

### Added

- **Dev Lifecycle Skill** - Added structured SDLC skill with phase references and helper scripts
- **Debug Skill** - Added reusable debug skill definitions for agent workflows
- **Web Skill Search Experience** - Added `/skills` web page and related docs/navigation updates
- **Memory Search Table Output** - Added `ai-devkit memory search --table` for terminal-friendly results

### Changed

- **Skill Registry Data** - Updated skill registry/index content and automated rebuild outputs
- **Documentation** - Added/updated AI phase docs for setup wizard, web skill search, and memory search table output

### Fixed
- **Init Environment Parsing** - Improved `init -e` handling for full environment values

## [0.11.0] - 2026-02-06

### Added

- **Skill Search** - New `skill find` command to discover skills across all registries
  - **Keyword Search**: Find skills by name or description (e.g., `ai-devkit skill find typescript`)
- **Skill Index Rebuild** - New `skill rebuild-index` command for search feature

### Changed

- **Native Fetch** - Migrated network calls from `https` to native `fetch` API for cleaner code
- **GITHUB_TOKEN Support** - GitHub API calls now use `GITHUB_TOKEN` environment variable when available

## [0.10.0] - 2026-02-01

### Added

- **Agent Management** - Detect and control external AI agents
  - **List Agents**: `ai-devkit agent list` - View running agents (Claude Code, etc.)
  - **Open Agent**: `ai-devkit agent open <name>` - Focus agent terminal window
  - **Terminal Support**: Works with tmux, iTerm2, and Apple Terminal
  - **Fuzzy Matching**: Open agents by partial name

## [0.9.0] - 2026-01-28

### Added

- **Terminal UI Standardization** - Centralized terminal output utility for consistent CLI experience
- **Skill Update Command** - New `ai-devkit skill update` command for updating skills from registries
  - **Update All Skills**: `ai-devkit skill update` - Updates all cached skill registries via git pull
  - **Update Specific Registry**: `ai-devkit skill update <registry-id>` - Updates only the specified registry (e.g., `ai-devkit skill update anthropic/skills`)

### Changed

- **Module Resolution** - Updated TypeScript configuration from Node16 to CommonJS for better compatibility

### Fixed

- **Graceful Exit** - Commands now properly exit with code 0 on successful completion
  - `skill list` - Added explicit process.exit(0) when no skills found
  - `skill remove` - Added explicit process.exit(0) after successful removal

## [0.8.1] - 2026-01-26

### Added

- **Custom Skill Registries** - Support `skills.registries` in global `~/.ai-devkit/.ai-devkit.json` for adding multiple registries that merge with defaults and override on conflicts.
- **Global Registry Reader** - New global config reader for resolving custom registries in skill commands.

### Changed

- **Skill Registry Resolution** - Skill commands now merge default and custom registries, with offline cache fallback when a registry URL is not configured.

## [0.8.0] - 2026-01-26

### Added

- **Memory Skill Template** - New skill for integrating memory service capabilities into agent workflows
- **Comprehensive Documentation** - Added extensive documentation pages for:
  - Getting Started guide
  - Supported AI agents reference
  - Development with AI DevKit
  - Debug workflows
  - Understanding existing code
  - Memory service usage
  - Skills management
- Updated base template for all environments

## [0.7.0] - 2026-01-25

### Added

- **Skill Management** - Centralized registry for managing Agent Skills across projects
  - **One-Command Installation**: `ai-devkit skill add <registry>/<repo> <skill-name>`
  - **Local Cache**: Skills stored in `~/.ai-devkit/skills/` to avoid duplication
  - **Symlink-First Strategy**: Symlinks with automatic copy fallback for Windows
  - **Multi-Environment Support**: Works with Cursor, Claude Code, Codex, OpenCode, and Antigravity
  - **CLI Commands**:
    - `ai-devkit skill add <registry>/<repo> <skill-name>` - Install a skill from registry
    - `ai-devkit skill list` - List all installed skills with sources
    - `ai-devkit skill remove <skill-name>` - Remove skill from project
  - **Features**:
    - Centralized registry file (`skills/registry.json`) with verified repositories
    - Automatic `.ai-devkit.json` creation if missing
    - Environment filtering (only shows/uses environments with skill support)
    - Git repository caching for efficient reuse across projects
    - Validation for registry IDs and skill names (follows Agent Skills spec)

## [0.6.0] - 2026-01-22

### Added

- **Knowledge Memory Service** (`packages/memory`) - A lightweight MCP-based memory service for AI agents
  - Store and retrieve actionable knowledge using SQLite with FTS5 full-text search
  - **Core Features**:
    - 🔍 **Full-Text Search** - FTS5 with BM25 ranking
    - 🏷️ **Tag-Based Filtering** - Boost results by contextTags
    - 📁 **Scoped Knowledge** - global, project, or repo-specific rules
    - 🔄 **Deduplication** - Prevents duplicate content
  - **CLI Integration**: New `memory` command family
    - `ai-devkit memory store` - Store new knowledge items
    - `ai-devkit memory search` - Search for relevant knowledge
- **Global Setup Command** - New `ai-devkit setup --global` command for installing commands globally
  - Copy AI DevKit commands to global environment folders
  - Support for Antigravity (`~/.gemini/antigravity/global_workflows/`) and Codex (`~/.codex/prompts/`)
  - Interactive environment selection with only global-capable environments shown
  - Overwrite prompts for existing global commands
  - Cross-platform support using `os.homedir()` and `path.join()`

## [0.5.0] - 2025-01-15

### Added

- **Antigravity Support** - Added support for Google Antigravity
- **New Slash Command** - `/simplify-implementation` for analyzing and simplifying existing implementations

### Changed

- **Dynamic TOML Generation** - Refactored TemplateManager to dynamically generate `.toml` files from `.md` files at runtime

## [0.4.2] - 2025-11-05

- Fixed Gemini CLI integration [https://github.com/codeaholicguy/ai-devkit/issues/3](https://github.com/codeaholicguy/ai-devkit/issues/3)
- Added test for TemplateManager.ts
- Fixed Github Copilot integration [https://github.com/codeaholicguy/ai-devkit/issues/4](https://github.com/codeaholicguy/ai-devkit/issues/4)

## [0.4.0] - 2025-10-31

### Added

- **Multi-Environment Setup** - Support for 10 AI development environments
  - Interactive environment selection with multi-choice prompts
  - Support for Cursor, Claude Code, GitHub Copilot, Google Gemini, OpenAI Codex, Windsurf, KiloCode, AMP, OpenCode, and Roo Code
  - Unified template structure with AGENTS.md files for all environments
  - Environment-specific command directories and configuration files
  - Override protection with confirmation prompts for existing environments
  - Config persistence storing selected environments array

### Changed

- **Breaking Changes** - Removed legacy single-environment support for cleaner API
  - Renamed `EnvironmentId` to `EnvironmentCode` throughout codebase
  - Removed legacy `Environment` type union (cursor | claude | both)
  - Updated config schema to use `environments: EnvironmentCode[]`
  - All environments now use standardized AGENTS.md context files

### Technical Improvements

- **Testing Infrastructure** - Complete test suite implementation
- **Architecture** - Modular design improvements

## [0.3.0] - 2025-10-15

### Added

- `/debug` - Structured assistant for clarifying issues, analyzing options, and agreeing on a fix plan before coding
- `/capture-knowledge` - Analyze and explain how code works from any entry point
  - Supports file, folder, function, and API endpoint analysis
  - Recursive dependency analysis with configurable depth (max: 3)
  - Automatic generation of mermaid diagrams (flowcharts, sequence, architecture, class diagrams)
  - Knowledge capture documentation saved to `docs/ai/implementation/knowledge-{feature-name}.md`
  - Visual dependency tree and component relationship mapping
  - Includes error handling, performance considerations, and improvement suggestions

## [0.2.0] - 2025-10-14

### Added

- Eight slash commands for Cursor and Claude Code:
  - `/new-requirement` - Complete guided workflow from requirements to PR/MR creation
  - `/code-review` - Structured local code reviews
  - `/execute-plan` - Walk feature plans task-by-task
  - `/writing-test` - Generate tests with guidance for 100% coverage
  - `/update-planning` - Reconcile progress with planning docs
  - `/check-implementation` - Compare implementation with design
  - `/review-design` - Review system design and architecture
  - `/review-requirements` - Review and summarize requirements
- Claude workspace configuration file (`CLAUDE.md`)
- Cursor rules file (`ai-devkit.md`)
- Design documentation requirements for mermaid diagrams (architecture and data flow)

## [0.1.0] - 2025-10-14

### Added

- Initial release of AI DevKit CLI
- Interactive `init` command for project initialization
- Support for Cursor and Claude Code environments
- Seven phase templates: requirements, design, planning, implementation, testing, deployment, monitoring
- `phase` command for adding individual phases
- Configuration management with `.ai-devkit.json`
- Template overwrite prompts for existing files
- Comprehensive documentation and README
- TypeScript support with full type definitions
- Cursor rules in `.cursor/rules/` directory
- Cursor slash commands as individual Markdown files in `.cursor/commands/`
- Claude Code workspace configuration in `CLAUDE.md`

### Features

- Interactive prompts with Inquirer
- Flag-based overrides for automation
- Markdown templates with YAML frontmatter
- Cursor rules and slash commands generation
- Claude Code workspace configuration
- State tracking for initialized phases
