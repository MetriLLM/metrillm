# AGENTS.md — MetriLLM CLI (`MetriLLM/metrillm`)

Guidelines for AI agents and contributors working on this repository.

## Project Overview

MetriLLM is an open-source CLI tool that benchmarks local LLM models running on Ollama, LM Studio, llama.cpp, MLX-LM or vLLM. It measures performance (tok/s, TTFT, memory, CPU load) and quality (reasoning, math, coding, instruction following, structured output, multilingual), then computes a hardware fitness verdict.

- **License**: Apache 2.0
- **Language**: TypeScript (ESM, Node 20+)
- **Runtimes**: Ollama (`src/core/ollama-client.ts`), LM Studio (`src/core/lm-studio-client.ts`), llama.cpp (`src/core/llama-cpp-client.ts`), abstracted via `src/core/runtime.ts`
- **MLX-LM and vLLM**: use the shared loopback chat transport in `src/core/llama-cpp-client.ts`. Require an advertised model, disable benchmark telemetry and refuse upload, including through MCP. See [local diagnostics](docs/multi-backend.md#local-diagnostics).
- **llama.cpp results**: saved locally by default. Explicit sharing publishes an unranked result. Benchmark telemetry is disabled. See [runtime setup and metric limits](docs/multi-backend.md#llamacpp).
- **Companion repo**: `MetriLLM/metrillm-web` (private) — leaderboard website at `metrillm.dev`

## Project Structure

```
src/
  benchmarks/       # Benchmark runners (performance + 6 quality categories)
  commands/         # CLI command handlers (bench, list, document-pilot)
  core/             # Infrastructure (runtime clients, hardware detection, storage, upload, telemetry)
  datasets/         # Ground truth JSON fixtures for quality evaluation
  scoring/          # Score computation (performance, quality, fitness verdict)
  ui/               # CLI output (tables, spinners, menus, verdict display)
  index.ts          # Entry point — dispatches document-pilot, otherwise loads cli-main.ts
  cli-main.ts       # Commander.js CLI with interactive menu fallback
  types.ts          # Shared types (also used by companion website)
tests/              # Vitest unit/regression tests (flat *.test.ts files)
mcp/                # MCP server for IDE integration (Claude Code, Cursor, etc.)
plugins/            # IDE plugins (Claude Code, Cursor)
scripts/            # Smoke, document pilot, Homebrew and database helpers
docs/               # Technical documentation
```

## Commands

```bash
npm run dev            # Run CLI from source (tsx)
npm run build          # Build distributable CLI (tsup → dist/index.mjs)
npm run typecheck      # tsc --noEmit
npm test               # Vitest run (all tests)
npm run test:watch     # Vitest watch mode
npm run test:coverage  # Vitest with V8 coverage (thresholds enforced)
npm run ci:verify      # Full CI gate: typecheck + coverage + build
npm run security:audit # Dependency vulnerability audit
npm run test:e2e:smoke # Real Ollama integration test (requires running Ollama)
```

Run a single test: `npx vitest run tests/scoring.test.ts`

## Coding Conventions

- **Indentation**: 2 spaces
- **Modules**: Small pure helpers in `src/utils.ts`, domain logic in module-specific files
- **Imports**: ESM only (`import`/`export`), no CommonJS

## Testing

- **Framework**: Vitest (`tests/*.test.ts`)
- Add focused regression tests for every bug fix (especially scoring, parsing, menu flow, sandboxing)
- Keep tests deterministic — no external network calls unless in dedicated smoke scripts
- Before opening a PR: `npm run ci:verify && npm run security:audit`

## Commit Guidelines

- One logical change per commit
- PRs should include: what changed, why, risk/impact notes, test evidence

## Security

- **Node >= 20** required (`.nvmrc`)
- Env vars used: `METRILLM_SUPABASE_URL`, `METRILLM_SUPABASE_ANON_KEY`, `OLLAMA_HOST` (targets non-default Ollama endpoints), `LM_STUDIO_BASE_URL`, `LLAMA_CPP_BASE_URL`, `MLX_LM_BASE_URL`, `VLLM_BASE_URL`, `METRILLM_PUBLIC_RESULT_BASE_URL`, `METRILLM_STREAM_STALL_TIMEOUT_MS`, `METRILLM_POSTHOG_KEY` (inlined at build time), and the optional `LM_STUDIO_API_KEY`, `LLAMA_CPP_API_KEY`, `MLX_LM_API_KEY`, `VLLM_API_KEY`
- `src/benchmarks/coding.ts` runs LLM-generated code in a Node VM sandbox — changes require extra care

Cyril’s decision (2027-01-02): prioritize publishing eligible full Ollama and LM Studio CLI benchmarks. Auto-share and keyed usage telemetry default to ON independently. Keep saved refusals, including unmarked "ask", and honor each opt-out. Never publish on Ctrl+C at a prompt. Keep upload restrictions for CI, JSON and performance-only runs. These flags do not disable CLI telemetry. Preserve MCP and backend restrictions. Keep Settings and the website consistent with these defaults.

## Database

Supabase (PostgreSQL) with RLS — public read + public insert, immutable rows. Official upload defaults are built into `src/core/uploader.ts`; env vars override them. The migrations in supabase/migrations are historical. Compare the deployed schema and policies before any migration. Never replay the full history on an existing database.

## CI

GitHub Actions (`.github/workflows/ci.yml`): typecheck + coverage + build + audit on every push/PR that changes more than Markdown. Ollama smoke test is manual-only.

**Important**: Root tests import code from `mcp/src/` — any dependency used there (e.g., `zod`) must also be listed in root `devDependencies`, because CI only runs `npm ci` at root level.

## Release

Triggered by pushing a `v*` git tag. Workflow: `.github/workflows/release.yml`.

**Automated** (via release workflow): npm publish (`metrillm` + `metrillm-mcp`), MCP Registry via GitHub OIDC after npm propagation, GitHub Release with changelog extraction, smoke tests on Ubuntu/macOS/Windows.

**Manual steps required before tagging**:
1. Bump version in: `package.json`, `mcp/package.json`, `mcp/server.json`, `plugins/claude-code/.claude-plugin/plugin.json`, `plugins/cursor/.cursor-plugin/plugin.json`
2. Update `CHANGELOG.md` (move [Unreleased] items to versioned section)
3. Run `npm run ci:verify` locally
4. Commit, tag (`git tag vX.Y.Z`), push tag

**Manual steps required after release workflow completes**:
5. Homebrew: `./scripts/update-homebrew-formula.sh X.Y.Z`, commit and push
6. Verify the MCP Registry lists the same version as `mcp/server.json`.

**Distribution channels**: npm (metrillm), npm (metrillm-mcp), GitHub Release, Homebrew tap, MCP Registry, Claude Code plugin, Cursor plugin.
