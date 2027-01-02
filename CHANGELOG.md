# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.6.0] - 2027-01-02

### Changed

- Full Ollama and LM Studio benchmarks publish by default again. Use `--no-share` to skip publication for one run. Usage stats also default to on when configured. Use `--no-telemetry` to turn them off until you enable them again. Saved preferences still apply, including “ask before sharing”.
- Scripts without a terminal can publish results. Auto-share includes hardware, measurements and model answers. If you have a saved profile, it also publishes your nickname and sends your email for private contact on the official site. Explicit `--share` omits the profile. The CLI prints the link without opening a browser. Use `--ci-no-menu` to require explicit `--share`, or `--json` to suppress uploads entirely. Both modes can still send usage stats.

### Fixed

- Ctrl+C at the thinking mode prompt stops the benchmark before publication. The CLI checks your telemetry preference before each event and reloads settings before saving changes from a prompt.

## [0.5.0] - 2027-01-01

### Changed

The CLI now asks before it publishes a benchmark result or sends usage stats. If you already use it, two things change:

- **You may be asked again.** Auto-share stays on only if your saved settings record that you chose it. Otherwise, including some older "Always share" choices, the share prompt comes back, with "No" preselected. If you never chose about usage stats, they are off until you answer a one-time question in an interactive `bench`.
- **Scripts may need `--share`.** A run without a terminal no longer publishes unless you had chosen auto-share. Add `--share` to scripts that counted on the old default. As before, `--ci-no-menu` publishes only with `--share`, and `--json` never publishes.

A choice you made with `--telemetry`, `--no-telemetry` or the settings is kept. The MCP server and runs without a terminal never ask about usage stats, and send them only if you agreed earlier. The MCP `share_result` tool still publishes as soon as it is called, so your assistant should ask you first.

### Fixed

- Ctrl+C at a benchmark profile question now stops the run. Before, it only closed the question, and the result could still be uploaded.

## [0.4.1] - 2027-01-01

### Fixed

- The share prompt, benchmark profile prompt and settings hint now say what sharing sends. When you share from the prompt, auto-share included, a benchmark profile adds your nickname to the public record and stores your email privately; the email is never published. `--share` leaves the profile out. The official leaderboard keeps the email hash private; other servers may publish it. Version 0.4.0 wrongly said that no personal data was published and that your email was never stored.

## [0.4.0] - 2026-12-30

### Added

- Run local diagnostics against MLX-LM and vLLM from the CLI or MCP. Use `metrillm list --backend mlx-lm` or `metrillm list --backend vllm`, then pass an advertised ID with `--model`. Results stay on your machine.
- Benchmark llama.cpp from the CLI or MCP. Only share a full result with a public model alias and explicit confirmation. Shared llama.cpp results have no leaderboard rank.
- Try the offline document pilot from a source checkout. It checks citations and missing information on a local llama.cpp server.

### Changed

- Terminal output now warns about scoring errors in historical results. Raw JSON retains its existing format. Treat them as records of past runs. The experimental Score v1 calculator runs offline and does not issue public rankings.

## [0.3.0] - 2026-12-30 (tag only, unpublished on npm)

### Added

- Benchmark GGUF models through a local llama.cpp server from the CLI or MCP. Results stay local by default. To share a full run, start the server with a public model alias that contains no file path. Use `--share` without `--json` in the CLI or set `confirmPublic: true` in MCP. Shared llama.cpp results appear on a public page without a leaderboard rank.

### Fixed

- MCP clients now see the installed server version when they connect.
- Ollama uses the configured host for generation as well as version checks.
- Saving settings replaces the previous file only after the new private file has been written.
- A retry of the same saved result returns its existing URL without changing the contributor.
- A failed contact update no longer goes unnoticed after a successful upload.
- Progress messages go to stderr so callers can parse the JSON output.
- MCP validates local benchmark files before sharing and rejects symbolic links.

## [0.2.6] - 2026-03-16

### Fixed

- Preserve legacy auto-share opt-out preference when migrating user settings to new format.

## [0.2.5] - 2026-03-14

### Fixed

- Harden LM Studio request negotiation: extract shared retry loop, cache output limit mode per endpoint, and add explicit error when both `max_output_tokens` and `max_tokens` are rejected.

## [0.2.4] - 2026-03-14

### Fixed

- Include LM Studio models from v0 listing API fallback.

## [0.2.3] - 2026-03-14

### Added

- Runtime-unavailable guidance: clearer error messages when Ollama or LM Studio is not reachable, with install/start instructions.
- All install commands now use `@latest` to ensure users always get the latest version.
- PRD for TTY rendering migration to standard libraries (@clack/prompts, wrap-ansi, gradient-string, boxen).
- Supabase migrations tracked in git (11 previously untracked migration files).

### Fixed

- Version and update checks are now install-channel-aware (npm, Homebrew, npx) with correct update commands.
- Interactive menu repaint stabilized: replaced save/restore cursor with relative cursor movement to prevent ghost lines on terminal resize or long menus.

## [0.2.2] - 2026-03-06

### Added

- Auto-update check at CLI startup — non-intrusive npm registry check (cached 24h, 3s timeout) with "Update" option in the interactive menu.
- Windows PowerShell execution policy detection and user-friendly warning.
- Reassuring message after Guru Meditation easter egg.
- Email privacy clarification at every prompt point.

### Fixed

- Preserve backend selection and harden perf/runtime metrics.
- UI code review — shared stripAnsi, email prompt loop, export error message.
- LM Studio memory estimates and measurement parity.
- Normalize hardware parsing and core display (threads vs cores).
- tok/s parity and stream timeout handling for LM Studio.

## [0.2.1] - 2026-03-04

### Fixed

- Upgrade systeminformation ^5.23.5 → ^5.31.2 — resolves 4 High supply-chain CVEs.
- Upgrade @modelcontextprotocol/sdk ^1.12.1 → ^1.27.1 — resolves 3 High supply-chain CVEs.
- MCP server now works zero-config — no environment variables needed for leaderboard upload.
- Fix MCP server version announcement (was stuck at 0.1.0).
- Harden LM Studio non-thinking detection (regex + system prompt improvements).

## [0.2.0] - 2026-03-03

### Added

- CPU load measurement during inference — surfaces the MLX vs GGUF/llama.cpp difference (avg + peak %).
- Bench environment context: thermal pressure, swap delta, battery status detection.
- LM Studio runtime backend with full CLI, menu, and MCP support.
- Homebrew formula (`Formula/metrillm.rb`) and tap installation support.
- DB rescore migration script for batch re-scoring of existing results.

### Changed

- Performance score reweighted from 40/30/30 to 50/20/30 (speed/TTFT/memory).
- Global score reweighted from 40/60 to 30/70 (hardware/quality).
- Default Supabase config embedded for zero-config upload.

### Fixed

- LM Studio streaming `evalDuration` now uses token timing for accurate tok/s.
- CLI exits cleanly after interactive menu quit.
- Experimental Node TS stripping gated behind env var.
- Trailing runtime control tokens stripped robustly.
- Model format derived per-model for LM Studio uploads.

## [0.1.0] - 2026-03-02

### Added

- Claude Code and Cursor plugins for easier IDE integration.
- MCP server support for tool-based integrations.
- Multi-backend support with runtime/backend metadata.
- Telemetry enabled by default with explicit opt-out support.

### Fixed

- Sandbox hardening for coding benchmark execution.
- Coding benchmark reliability improvements (including TS annotation stripping and subprocess robustness).
- ASCII banner and cross-terminal rendering portability.
- Stream stall detection and timeout resilience.

### Changed

- Project rename from `LLMeter` to `MetriLLM` across the codebase and docs.

### Performance

- Leaderboard ranking query optimized to a single RPC call instead of multiple count queries.
