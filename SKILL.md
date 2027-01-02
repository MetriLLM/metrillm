---
name: metrillm
description: Find the best local LLM for your machine. Tests speed, quality and RAM fit, then tells you if a model is worth running on your hardware.
argument-hint: "[model-name]"
author: MetriLLM
source: https://github.com/MetriLLM/metrillm
license: Apache-2.0
allowed-tools: Bash, Read
install: npm install -g metrillm@latest
---

# MetriLLM — Find the Best LLM for Your Hardware

Test any local model and get a clear verdict: is it worth running on your machine?

## Prerequisites

1. **Node.js 20+** — check with `node -v`
2. A local runtime installed and running
   - Ollama: [ollama.com](https://ollama.com), then `ollama serve`
   - LM Studio: [lmstudio.ai](https://lmstudio.ai), load a model and start the server
   - llama.cpp, or MLX-LM and vLLM for local diagnostics: see [runtime setup](docs/multi-backend.md)
3. **MetriLLM CLI** — install globally:

```bash
npm install -g metrillm@latest
```

## Usage

### List available models

```bash
metrillm list
```

Ollama is the default. For another runtime, add `--backend lm-studio`, `llama-cpp`, `mlx-lm` or `vllm` to `list` and `bench`.

### Run a full benchmark

```bash
metrillm bench --model $ARGUMENTS --json
```

This measures:
- **Performance**: tokens/second, time to first token, memory usage
- **Quality**: reasoning, math, coding, instruction following, structured output, multilingual
- **Fitness verdict**: EXCELLENT / GOOD / MARGINAL / NOT RECOMMENDED

### Performance-only benchmark (faster)

```bash
metrillm bench --model $ARGUMENTS --perf-only --json
```

Skips quality evaluation — measures speed and memory only.

### View previous results

```bash
ls ~/.metrillm/results/
```

Read any JSON file to see full benchmark details.

### Share to the public leaderboard

```bash
metrillm bench --model $ARGUMENTS --share
```

This runs a new benchmark, then uploads its result to the [MetriLLM community leaderboard](https://metrillm.dev) — an open, community-driven ranking of local LLM performance across real hardware. Compare your results with others and help the community find the best models for every setup. The public record holds the full benchmark result: model details, hardware specs, performance and quality measurements, scores and run metadata. This command does not attach your benchmark profile. The interactive share flow (auto-share included) adds your nickname when a profile exists. It also sends a hash of your email, which the official leaderboard keeps private (another destination publishes it unless its database removes it), and the email itself as a private contact. llama.cpp results are published unranked. MLX-LM and vLLM results cannot be shared.

## Interpreting Results

Scores and verdicts are historical diagnostics. The /100 scale depends on the host, and reasoning item 43 has a wrong answer key ([erratum](docs/corpus-audit.md)). The terminal output no longer prints a verdict; read `fitness.verdict` in the JSON.

| Verdict | Score | Meaning |
|---|---|---|
| EXCELLENT | >= 80 | Fast and accurate — great fit |
| GOOD | >= 60 | Solid — suitable for most tasks |
| MARGINAL | >= 40 | Usable but with tradeoffs |
| NOT RECOMMENDED | < 40 | Too slow or inaccurate |

Key metrics to highlight:
- `tokensPerSecond` > 30 = good for interactive use
- `ttft` < 500ms = responsive
- `memoryUsedGB` vs available RAM = will it fit?

## Tips

- Use `--perf-only` for quick tests
- Close GPU-intensive apps before benchmarking
- Benchmark duration varies depending on model speed and response length

## Open Source

MetriLLM is free and open source (Apache 2.0). Contributions, issues, and feedback are welcome: [github.com/MetriLLM/metrillm](https://github.com/MetriLLM/metrillm)
