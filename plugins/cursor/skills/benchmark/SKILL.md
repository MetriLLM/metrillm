---
name: benchmark
description: Benchmark a local LLM model with MetriLLM. Measures performance (tok/s, TTFT, memory) and quality (reasoning, math, coding, instruction following, structured output, multilingual). Use when the user wants to test, compare, or evaluate a local model.
argument-hint: "[model-name]"
allowed-tools: Bash, Read, Glob, Grep
---

# Benchmark a Local LLM Model

Run an MetriLLM benchmark on a locally available model. This skill handles setup verification, model selection, benchmark execution, and result interpretation.

## Prerequisites Check

Before running any benchmark, verify the environment:

1. **Runtime reachable**: Run `metrillm list` to check Ollama, the default backend. Use `metrillm list --backend <name>` (`lm-studio`, `llama-cpp`, `mlx-lm`, `vllm`) for another runtime and tell the user to start that runtime first.
2. **MetriLLM available**: If the MetriLLM MCP server is connected, use the MCP tools directly. Otherwise, check if `metrillm` works.

## Workflow

### Step 1 — Select the model

If `$ARGUMENTS` is provided, use it as the model name. Otherwise:

- **With MCP**: Use the `list_models` tool to list available models.
- **Without MCP**: Run `metrillm list` (or `metrillm list --backend <name>`).

Help the user pick a model if they're unsure. Smaller models (1-3B) benchmark faster (~30s). Larger models (7B+) take 2-5 minutes.

### Step 2 — Run the benchmark

**With MCP** (preferred):
Use the `run_benchmark` tool with the model name, plus `runtime` when it is not Ollama. Set `perfOnly: true` for performance-only (faster).

**Without MCP** (add `--backend <name>` when the runtime is not Ollama):
```bash
metrillm bench --model <model-name> --json
```

For performance-only (skip quality tests, much faster):
```bash
metrillm bench --model <model-name> --perf-only --json
```

### Step 3 — Interpret results

The benchmark produces a JSON result with:

| Metric | What it means |
|---|---|
| `performance.tokensPerSecond` | Generation speed. >30 tok/s = good for interactive use |
| `performance.ttft` | Time to first token in ms. <500ms = responsive |
| `performance.memoryUsedGB` | RAM/VRAM consumed during inference |
| `fitness.verdict` | EXCELLENT / GOOD / MARGINAL / NOT RECOMMENDED |
| `fitness.globalScore` | 0-100 composite score (30% perf + 70% quality) |
| `fitness.interpretation` | Human-readable summary of the verdict |

On llama.cpp, MLX-LM and vLLM, model memory is unavailable: do not read it as 0 GB.

Scores and verdicts are historical diagnostics. The /100 scale depends on the host, and reasoning item 43 has a wrong answer key ([erratum](https://github.com/MetriLLM/metrillm/blob/main/docs/corpus-audit.md)). The terminal output no longer prints a verdict; read `fitness.verdict` in the JSON.

Present the results in a clear, concise format. Highlight the verdict prominently.

### Step 4 — Compare (optional)

If the user wants to compare models:

- **With MCP**: Use the `get_results` tool to retrieve previous results.
- **Without MCP**: Read JSON files from `~/.metrillm/results/`.

Compare side-by-side on key metrics.

### Step 5 — Share (optional)

If the user wants to share results to the public leaderboard:

- **With MCP**: Use the `share_result` tool with the result file path (the `file` field returned by `get_results`).
- **Without MCP**: `metrillm bench --model <model-name> --share` (runs a new benchmark, then publishes it)

llama.cpp results are unranked, and `share_result` requires `confirmPublic: true` for them once the user has agreed to publish. MLX-LM and vLLM results cannot be shared.

Uses official upload defaults by default. For self-hosted/staging deployments, set `METRILLM_SUPABASE_URL`, `METRILLM_SUPABASE_ANON_KEY` and `METRILLM_PUBLIC_RESULT_BASE_URL`.

## Tips

- Use `--perf-only` / `perfOnly: true` for quick tests when quality scoring isn't needed
- Qwen3 and other "thinking" models generate many tokens and take significantly longer
- Close other GPU-intensive applications before benchmarking for accurate results
- Run the same model twice to verify consistency — first run may be slower due to model loading
