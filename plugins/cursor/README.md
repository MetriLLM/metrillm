# MetriLLM Plugin for Cursor

Benchmark local LLM models directly from Cursor. Measures performance (tok/s, TTFT, memory), quality (reasoning, math, coding, instruction following, structured output, multilingual), and computes a hardware fitness verdict.

## Installation

Copy the plugin directory to your Cursor plugins folder:

```bash
cp -r plugins/cursor ~/.cursor/plugins/local/metrillm
```

Or install from the Cursor marketplace when available.

## What's included

| Component | Description |
|---|---|
| **MCP Server** | `metrillm-mcp` — 4 tools: `list_models`, `run_benchmark`, `get_results`, `share_result` |
| **Skill: /benchmark** | Run a full benchmark on any local model |
| **Skill: metrillm-guide** | Background context auto-activated when relevant |
| **Agent: benchmark-advisor** | Read-only agent that analyzes and compares results |
| **Rule: model-selection** | Suggests benchmarking when you discuss local model choices |

## Usage

### Benchmark a model

```
/metrillm:benchmark llama3.2:3b
```

### Ask the advisor

```
@benchmark-advisor Which of my tested models is best for coding?
```

### Use MCP tools directly

The MCP server exposes 4 tools:
- `list_models` — List available models from a runtime (`runtime`, default `ollama`)
- `run_benchmark` — Run a benchmark (optional `runtime`, `perfOnly` and `thinking`)
- `get_results` — Retrieve previous results (optional `runtime` and model filter)
- `share_result` — Publish a saved result and return its URL (llama.cpp results are unranked)

### Auto-suggestion

The `metrillm-model-selection` rule will suggest benchmarking when you discuss local model selection, performance, or hardware fitness.

## Requirements

- A supported local runtime installed and running, such as [Ollama](https://ollama.ai), LM Studio or llama.cpp (MLX-LM and vLLM for local diagnostics)
- At least one local model available in that runtime
- Node.js >= 20

## Links

- [MetriLLM CLI](https://github.com/MetriLLM/metrillm)
- [Public Leaderboard](https://metrillm.dev/leaderboard)
- [MCP Server docs](https://github.com/MetriLLM/metrillm/tree/main/mcp)
