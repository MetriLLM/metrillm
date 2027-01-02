# MetriLLM

[![CI](https://github.com/MetriLLM/metrillm/actions/workflows/ci.yml/badge.svg)](https://github.com/MetriLLM/metrillm/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](https://nodejs.org/)
[![License](https://img.shields.io/badge/license-Apache%202.0-blue)](LICENSE)

[![npm version](https://img.shields.io/npm/v/metrillm)](https://www.npmjs.com/package/metrillm)
[![npm downloads](https://img.shields.io/npm/dw/metrillm)](https://www.npmjs.com/package/metrillm)
[![GitHub stars](https://img.shields.io/github/stars/MetriLLM/metrillm)](https://github.com/MetriLLM/metrillm)

**Measure local model speed and task completion on your computer.**

> **Historical results · December 30, 2026.** The /100 score uses hardware-relative thresholds and time limits. Reasoning item 43 incorrectly credits Alice instead of Bob. Existing results keep their original values. Treat exported verdicts as historical fields. See the [erratum and exercise inventory](docs/corpus-audit.md) before comparing runs.

```bash
npm install -g metrillm@latest
metrillm bench
```

Full Ollama and LM Studio runs publish by default. To keep the result local and turn off usage stats, run `metrillm bench --no-share --no-telemetry`. The telemetry setting persists.

<p align="center">
  <img src="docs/images/cli1.png" width="48%" alt="MetriLLM CLI — interactive menu" />
  <img src="docs/images/cli2.png" width="48%" alt="MetriLLM CLI — hardware detection" />
</p>

[![MetriLLM Leaderboard](docs/images/leaderboard.png)](https://metrillm.dev)

## What You Get

- **Performance metrics**: tokens/sec, time to first token, memory usage, load time
- **Quality evaluation**: reasoning, coding, math, instruction following, structured output, multilingual (190 questions, 6 categories)
- **Global score** (0-100): 30% hardware fit + 70% quality
- **Historical export labels**: EXCELLENT / GOOD / MARGINAL / NOT RECOMMENDED
- **One-click share**: `--share` publishes your result and gives you a public URL.

## Historical Benchmark Results

> From the [public leaderboard](https://metrillm.dev) — these are archived labels, not current recommendations.

| Model | Machine | CPU | RAM | tok/s | TTFT | Global | Verdict |
|-------|---------|-----|-----|------:|-----:|-------:|---------|
| llama3.2:latest | Mac Mini | Apple M4 Pro | 64 GB | 98.9 | 125 ms | 77 | GOOD |
| mistral:latest | Mac Mini | Apple M4 Pro | 64 GB | 54.3 | 124 ms | 76 | GOOD |
| gemma3:4b | MacBook Air | Apple M4 | 32 GB | 35.9 | 303 ms | 72 | GOOD |
| gemma3:1b | MacBook Air | Apple M4 | 32 GB | 39.4 | 362 ms | 72 | GOOD |
| qwen3:1.7b | MacBook Air | Apple M4 | 32 GB | 37.9 | 3.1 s | 70 | GOOD |
| llama3.2:3b | MacBook Air | Apple M4 | 32 GB | 27.8 | 285 ms | 69 | GOOD |
| gemma3:12b | MacBook Air | Apple M4 | 32 GB | 12.3 | 656 ms | 67 | GOOD |
| phi4:14b | MacBook Air | Apple M4 | 32 GB | 11.1 | 515 ms | 65 | GOOD |
| mistral:7b | MacBook Air | Apple M4 | 32 GB | 13.6 | 517 ms | 61 | GOOD |
| deepseek-r1:14b | MacBook Air | Apple M4 | 32 GB | 10.8 | 30.0 s | 25 | NOT RECOMMENDED |

**Key takeaway**: Small models (1-4B) fly on Apple Silicon. Larger models (14B+) with thinking chains can choke even on capable hardware. [See full leaderboard &rarr;](https://metrillm.dev)

## Sharing and retries

Full Ollama and LM Studio runs publish automatically, even without a terminal. Use `--no-share` for one run or turn off auto-share in Settings to ask before each upload. With that preference, pressing Enter skips publication and scripts without a terminal skip it too. Existing choices still apply. Use `--share` to publish explicitly, including with `--ci-no-menu`. Neither `--json` nor `--perf-only` uploads results.

The public record holds the full benchmark result, hardware included. When you share from the prompt, auto-share included, the CLI adds your benchmark profile and offers to create one if you have none. The nickname is public. The email is stored as a private contact, and a hash of it goes with the result: the official leaderboard keeps that hash private, while another server publishes it unless its database removes it. `--share` and MCP add no profile.

Ollama and LM Studio send usage stats by default when a PostHog key is configured, including with `--no-share`, `--ci-no-menu`, `--json` or `--perf-only`. Change this setting with `--telemetry`, `--no-telemetry` or Settings. [Security design](SECURITY.md#security-design) lists what is sent.

If a response is lost, retry the same saved file with MCP’s `share_result`. For llama.cpp results, include `confirmPublic: true`. A matching run returns its original public link. Changing the nickname on a retry does not change attribution. A different result with the same identifier is rejected. An optional contact update can fail independently of the public result.

Self-hosted deployments need the [optional contact RPC](docs/self-hosted-contact.sql) to register a contact. It requires the existing benchmark_leads table with a unique email_hash and the anon role. Install it when missing. Before replacing the June implementation, back up and compare the function definition and grants. Anonymous retries leave the existing contact unchanged. Revoke anonymous execution if you need to suspend registrations. To undo a new installation, drop only the added function with signature `public.upsert_benchmark_lead(text, text, text)`. Benchmark uploads do not depend on contact storage.

## Offline document pilot (source checkout)

This diagnostic uses two small, fixed record questions. It produces JSON with one excluded warmup and five attempts per question. It never uploads, opens a browser, runs update checks, or writes historical results. Standard `bench --no-share` skips the upload without changing usage stats or the update check.

Build with `npm run build`. With a local Docker daemon and both images already installed (`ghcr.io/ggml-org/llama.cpp:server` and `node:20-bookworm-slim`), run `scripts/document-pilot.sh /absolute/path/to/model.gguf > report.json`. Use a trusted, single-file ChatML model. The script runs a CPU server with no external network, logs local image and model digests to stderr, then stops its own container. Docker must be able to mount the file. The report describes the container, not the physical host.

For a dedicated local llama.cpp server on IPv4 loopback port 8080, `node dist/index.mjs document-pilot` takes no options. Configure a simple model alias without spaces or paths. Use the script for isolation. A server alias alone cannot establish model identity. The pilot uses a fixed ChatML prefix and exact answers, so template differences can change the outcome. A complete report means the attempt evidence was collected, even if every answer was wrong. An incomplete report exits nonzero. Keep the report private. It contains model output.

The [offline scoring contract](docs/score-v1.md) requires all three task families. This pilot produces no points and cannot enter that campaign.

## Install

> Requires [Node 20+](https://nodejs.org/) and a local runtime:
> [Ollama](https://ollama.com/), [LM Studio](https://lmstudio.ai/), [llama.cpp](docs/multi-backend.md#llamacpp), or [MLX-LM and vLLM](docs/multi-backend.md#local-diagnostics) for local diagnostics.

```bash
# Install globally
npm install -g metrillm@latest
metrillm bench

# Alternative package managers
pnpm add -g metrillm@latest
bun add -g metrillm@latest

# Homebrew
brew install MetriLLM/metrillm/metrillm

# Or run without installing
npx metrillm@latest bench
```

## Usage

```bash
# Interactive menu
metrillm

# Benchmark all installed models
metrillm bench

# Benchmark a specific model
metrillm bench --model gemma3:4b

# Benchmark with LM Studio backend
metrillm bench --backend lm-studio --model qwen3-8b

# Publish your result and print its URL
metrillm bench --share

# CI/non-interactive mode
metrillm bench --ci-no-menu --share

# Force unload after the run (the default when benchmarking all models or with --ci-no-menu)
metrillm bench --model gemma3:4b --unload-after-bench

# Export results locally
metrillm bench --export json
metrillm bench --export csv
```

## Upload Configuration (CLI + MCP)

By default, production builds upload shared results to the official MetriLLM leaderboard (`https://metrillm.dev`).

- No CI secret injection is required for standard releases.
- Local/dev runs use the same default behavior.
- Self-hosted or staging deployments can override endpoints with:
  - `METRILLM_SUPABASE_URL`
  - `METRILLM_SUPABASE_ANON_KEY`
  - `METRILLM_PUBLIC_RESULT_BASE_URL`

If these variables are set to placeholder values (from templates), MetriLLM falls back to official defaults.

## Windows Users

PowerShell's default execution policy blocks npm global scripts. If you see `PSSecurityException` or `UnauthorizedAccess` when running `metrillm`, run this once:

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

Alternatively, use `npx metrillm@latest` which bypasses the issue entirely.

## Runtime Backends

| Backend | Flag | Default URL | Required env |
|---|---|---|---|
| Ollama | `--backend ollama` | `http://127.0.0.1:11434` | `OLLAMA_HOST` (optional) |
| LM Studio | `--backend lm-studio` | `http://127.0.0.1:1234` | `LM_STUDIO_BASE_URL` (optional), `LM_STUDIO_API_KEY` (optional) |
| llama.cpp | `--backend llama-cpp` | `http://127.0.0.1:8080` | `LLAMA_CPP_BASE_URL` (optional), `LLAMA_CPP_API_KEY` (optional) |
| MLX-LM | `--backend mlx-lm` | `http://127.0.0.1:8080` | `MLX_LM_BASE_URL`, `MLX_LM_API_KEY` (optional) |
| vLLM | `--backend vllm` | `http://127.0.0.1:8000` | `VLLM_BASE_URL`, `VLLM_API_KEY` (optional) |

Without `--backend`, `bench` and `list` use Ollama. The backend saved in the interactive menu settings applies to menu actions only. The menu offers Ollama, LM Studio and llama.cpp.

MLX-LM and vLLM require an explicit `--model`. Their [diagnostic results](docs/multi-backend.md#local-diagnostics) stay on your machine, even if you have enabled automatic sharing.

See [llama.cpp setup and available metrics](docs/multi-backend.md#llamacpp). Results stay local by default. To publish a full benchmark, run `metrillm bench --backend llama-cpp --share`. The public result has its own URL and is unranked. With `--json`, the CLI only saves and prints the result.

Shared runtime env:
- `METRILLM_STREAM_STALL_TIMEOUT_MS` (optional): stream watchdog for all backends, default `30000`, `0` disables it

LM Studio benchmark runs now use the native REST inference endpoint (`/api/v1/chat`) for both streaming and non-streaming generation.
The previous OpenAI-compatible inference path (`/v1/chat/completions`) has been retired from MetriLLM so tok/s and TTFT can rely on native LM Studio stats when available.
If a LM Studio response omits native token stats, MetriLLM still computes a score and shows the throughput as `estimated`.

For very large models, tune timeout flags:
- `--perf-warmup-timeout-ms` (default `300000`)
- `--perf-prompt-timeout-ms` (default `120000`)
- `--quality-timeout-ms` (default `120000`)
- `--coding-timeout-ms` (default `240000`)
- `--stream-stall-timeout-ms` (default `30000`, `0` disables stall timeout for any backend)

Benchmark Profile v1 (applied to all benchmark prompts):
- `temperature=0`
- `top_p=1`
- `seed=42`
- `thinking` follows your benchmark mode (`--thinking` / `--no-thinking`)
- Context window stays runtime default (`context=runtime-default`) and is recorded as such in metadata.

LM Studio non-thinking guard:
- When benchmark mode requests non-thinking (`--no-thinking` or default), MetriLLM now aborts if the model still emits reasoning traces (for result comparability).
- To disable it in LM Studio for affected models, put this at the top of the model chat template: `{%- set enable_thinking = false %}` then eject/reload the model.

## How Scoring Works

**Hardware Fit Score** (0-100) — how well the model runs on your machine:
- Speed: 50% (tokens/sec relative to your hardware tier)
- TTFT: 20% (time to first token)
- Memory: 30% (RAM efficiency)

**Quality Score** (0-100) — how well the model answers:
- Reasoning: 20pts | Coding: 20pts | Instruction Following: 20pts
- Structured Output: 15pts | Math: 15pts | Multilingual: 10pts

**Global Score** = 30% Hardware Fit + 70% Quality

Hardware is auto-detected and scoring adapts to your tier (Entry/Balanced/High-End). A model hitting 10 tok/s on a 8GB machine scores differently than on a 64GB rig.

[Full methodology &rarr;](https://metrillm.dev/methodology)

## Share Your Results

You can publish benchmarks without an account.

| Method | Command / Action | Best for |
|--------|-----------------|----------|
| **CLI** | `metrillm bench --share` | Terminal users |
| **MCP** | Call `share_result` tool | AI coding assistants |
| **Plugin** | `/benchmark` skill with share option | Claude Code / Cursor |

Sharing gives you a public URL, a share card, and a challenge link. MCP’s share_result response can include historical global and CPU percentiles. llama.cpp results require `--share` in the CLI or `confirmPublic: true` in MCP and are always unranked.

[Compare your results on the leaderboard &rarr;](https://metrillm.dev)

## MCP Server

Use MetriLLM from Claude Code, Cursor, Windsurf, or any MCP client — no CLI needed.

```bash
# Claude Code
claude mcp add metrillm -- npx metrillm-mcp@latest

# Claude Desktop / Cursor / Windsurf — add to MCP config:
# { "command": "npx", "args": ["metrillm-mcp@latest"] }
```

| Tool | Description |
|------|-------------|
| `list_models` | List locally available LLM models |
| `run_benchmark` | Run full benchmark (performance + quality) on a model |
| `get_results` | Retrieve previous benchmark results |
| `share_result` | Publish a saved benchmark and return its URL |

[Full MCP documentation &rarr;](mcp/README.md)

## Skills

Slash commands that work inside AI coding assistants — no server needed, just a Markdown file.

| Skill | Trigger | Description |
|-------|---------|-------------|
| `/benchmark` | User-invoked | Run a full benchmark interactively |
| `metrillm-guide` | Auto-invoked | Contextual guidance on model selection and results |

Skills are included in the [plugins](#plugins) below, or can be installed standalone:

```bash
# Claude Code
cp -r plugins/claude-code/skills/* ~/.claude/skills/

# Cursor
cp -r plugins/cursor/skills/* ~/.cursor/skills/
```

## Plugins

Pre-built bundles (MCP + skills + agents) for deeper IDE integration.

| Component | Description |
|-----------|-------------|
| MCP config | Auto-connects to `metrillm-mcp` server |
| Skills | `/benchmark` + `metrillm-guide` |
| Agent | `benchmark-advisor` — analyzes your hardware and recommends models |

**Install:**
```bash
# Claude Code
claude --plugin-dir ./plugins/claude-code

# Cursor
cp -r plugins/cursor ~/.cursor/plugins/local/metrillm
```

See [Claude Code plugin](plugins/claude-code/README.md) and [Cursor plugin](plugins/cursor/README.md) for details.

## Integrations

| Integration | Package | Status | Docs |
|-------------|---------|--------|------|
| CLI | [`metrillm`](https://www.npmjs.com/package/metrillm) | Stable | [Usage](#usage) |
| MCP Server | [`metrillm-mcp`](https://www.npmjs.com/package/metrillm-mcp) | Stable | [MCP docs](mcp/README.md) |
| Skills | — | Stable | [Skills](#skills) |
| Claude Code plugin | — | Stable | [Plugin docs](plugins/claude-code/README.md) |
| Cursor plugin | — | Stable | [Plugin docs](plugins/cursor/README.md) |

## Development

```bash
npm ci
npm run ci:verify     # typecheck + tests + build
npm run dev           # run from source
npm run test:watch    # vitest watch mode
```

## Homebrew Formula Maintenance

The tap formula lives in `Formula/metrillm.rb`.

```bash
# Refresh Formula/metrillm.rb with latest npm tarball + sha256
./scripts/update-homebrew-formula.sh

# Or pin a specific version
./scripts/update-homebrew-formula.sh X.Y.Z
```

After updating the formula, commit and push so users can install/update with:

```bash
brew tap MetriLLM/metrillm
brew install metrillm
brew upgrade metrillm
```

## Contributing

Contributions are welcome! Please read the [Contributing Guide](CONTRIBUTING.md) before submitting a pull request. All commits must include a DCO sign-off.

## License

[Apache License 2.0](LICENSE) — see [NOTICE](NOTICE) for trademark information.
