# MetriLLM MCP Server

[![npm version](https://img.shields.io/npm/v/metrillm-mcp)](https://www.npmjs.com/package/metrillm-mcp)

[MCP](https://modelcontextprotocol.io) (Model Context Protocol) server for [MetriLLM](https://github.com/MetriLLM/metrillm) — benchmark local LLMs directly from Claude Code, Cursor, Windsurf, Continue.dev, or any MCP-compatible client.

## Quick Start

### Claude Code

```bash
claude mcp add metrillm -- npx metrillm-mcp@latest
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "metrillm": {
      "command": "npx",
      "args": ["metrillm-mcp@latest"]
    }
  }
}
```

### Cursor / Windsurf / Continue.dev

Add to your editor's MCP configuration:

```json
{
  "mcpServers": {
    "metrillm": {
      "command": "npx",
      "args": ["metrillm-mcp@latest"]
    }
  }
}
```

## Prerequisites

- Node.js >= 20
- One local runtime available:
  - [Ollama](https://ollama.com) (`ollama serve`)
  - llama.cpp (local HTTP server on 127.0.0.1 or [::1])
  - [LM Studio](https://lmstudio.ai/) (Local Server enabled)
  - MLX-LM (`mlx_lm.server`) or vLLM (`vllm serve`) on 127.0.0.1 or [::1], for [local diagnostics](../docs/multi-backend.md#local-diagnostics)
- At least one model available on the selected runtime

## Available Tools

The `runtime` parameter accepts `"ollama"`, `"lm-studio"`, `"llama-cpp"` (or `"llamacpp"`), `"mlx-lm"` and `"vllm"`. It defaults to `"ollama"`. Server URLs and keys use the same [environment variables as the CLI](../README.md#runtime-backends).

### `list_models`

List all locally available LLM models.

| Param | Type | Default | Description |
|---|---|---|---|
| `runtime` | `"ollama" \| "lm-studio" \| "llama-cpp" \| "mlx-lm" \| "vllm"` | `"ollama"` | Inference runtime |

**Example response:**
```json
{
  "models": [
    { "name": "llama3.2:3b", "size": 2019393189, "parameterSize": "3.2B", "quantization": "Q4_K_M", "family": "llama" }
  ],
  "count": 1
}
```

### `run_benchmark`

Run a full benchmark (performance + quality) on a local model.

| Param | Type | Default | Description |
|---|---|---|---|
| `model` | `string` | *(required)* | Model name (e.g. `"llama3.2:3b"`) |
| `runtime` | `"ollama" \| "lm-studio" \| "llama-cpp" \| "mlx-lm" \| "vllm"` | `"ollama"` | Inference runtime |
| `perfOnly` | `boolean` | `false` | If `true`, measure performance only (skip quality) |
| `thinking` | `boolean` | `false` | Allow model reasoning during the benchmark |

With `perfOnly`, `globalScore` and `qualityScore` are `null`. With llama.cpp, MLX-LM and vLLM, `model` must be an ID returned by `list_models`, and `memoryUsedGB` and `memoryPercent` are `null`. MCP benchmarks are saved locally and never shared automatically.

The server never asks about usage stats. The published package is built without a PostHog key, so it sends none unless `METRILLM_POSTHOG_KEY` is set in its environment, and then only for Ollama and LM Studio runs if you enabled telemetry explicitly in the CLI.

**Example response:**
```json
{
  "success": true,
  "notice": "Historical /100 scores vary by host. Use for diagnostics only.\n...",
  "model": "llama3.2:3b",
  "verdict": "GOOD",
  "globalScore": 65,
  "performance": {
    "tokensPerSecond": 42.5,
    "ttftMs": 120,
    "memoryUsedGB": 2.1,
    "memoryPercent": 13
  },
  "performanceScore": { "total": 72, "speed": 35, "ttft": 17, "memory": 20 },
  "qualityScore": { "total": 62, "reasoning": 12, "coding": 10, "instructionFollowing": 14, "structuredOutput": 10, "math": 9, "multilingual": 7 },
  "interpretation": "This model runs well on your hardware.",
  "savedLocally": true
}
```

### `get_results`

Retrieve previous benchmark results stored locally.

| Param | Type | Default | Description |
|---|---|---|---|
| `model` | `string` | *(optional)* | Filter by model name (substring match) |
| `runtime` | `"ollama" \| "lm-studio" \| "llama-cpp" \| "mlx-lm" \| "vllm"` | `"ollama"` | Inference runtime |

Each entry holds `file`, `model`, `verdict`, `globalScore`, `tokensPerSecond` and `timestamp`. Pass `file` to `share_result`. The response also carries the `notice` about historical scores.

### `share_result`

Publish a saved benchmark after the user agrees to share it. The tool publishes as soon as it is called, without a prompt of its own, so your assistant should ask you first. It returns the public URL. llama.cpp results are unranked and need a full (not `perfOnly`) run. MLX-LM and vLLM results are local only and are rejected.

| Param | Type | Description |
|---|---|---|
| `resultFile` | `string` | Absolute path to the result JSON file inside `~/.metrillm/results/` |
| `confirmPublic` | `boolean` | For llama.cpp results, set to `true` after the user agrees to publish this result |

The response holds `id`, `url`, `alreadyShared` (`true` when this run was already published), `rankGlobalPct`, `rankCpuPct` and `totalCount`. Percentiles are `null` for unranked and performance-only results.

Uses official MetriLLM upload defaults out of the box.

Optional overrides for self-hosted/staging deployments:
- `METRILLM_SUPABASE_URL`
- `METRILLM_SUPABASE_ANON_KEY`
- `METRILLM_PUBLIC_RESULT_BASE_URL`

## Architecture

The MCP server is a thin wrapper around the existing MetriLLM CLI logic:

```
mcp/src/index.ts  → MCP entry point (stdio transport)
mcp/src/tools.ts  → Tool definitions + calls to CLI modules
    ↓
../src/core/      → CLI logic reused directly
../src/commands/  → CLI commands (bench)
```

`mcp/src/bench-result-schema.ts` validates a result file before `share_result` publishes it.

No code duplication — the MCP server imports CLI modules directly.

## Supported Runtimes

| Runtime | Status |
|---|---|
| Ollama | Supported |
| LM Studio | Supported |
| llama.cpp | Supported |
| MLX-LM | Local diagnostics only |
| vLLM | Local diagnostics only |

Listing, benchmarking and history tools accept `runtime`. Sharing reads the backend from the saved result.

## License

[Apache License 2.0](../LICENSE)
