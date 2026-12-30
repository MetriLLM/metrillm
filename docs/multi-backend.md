# Multi-Backend Architecture

MetriLLM supports multiple LLM inference backends through the `LLMRuntime` interface. Two dimensions affect benchmark scores:

- **Runtime backend** — the inference engine (Ollama, LM Studio, llama.cpp)
- **Model format** — the weight format reported by the runtime (for example: GGUF, MLX, Safetensors, ONNX, GGML)

These are independent: a single backend (e.g. LM Studio) can serve both GGUF and MLX models.

## Supported Backends

| Backend    | Format(s)          | API             | Default Port | Detection       |
|------------|--------------------|-----------------|--------------|-----------------|
| Ollama     | GGUF               | REST `/api`     | 11434        | `ollama serve`  |
| LM Studio  | Runtime-dependent  | Native REST     | 1234         | `/api/v1/models`|
| llama.cpp  | GGUF               | Chat completions | 8080        | `/models`, `/v1/models` |

### Diagnostic coverage and expansion

Only the three runtimes above are accepted by `bench`. The separate [offline document pilot](../README.md#offline-document-pilot-source-checkout) uses llama.cpp's native `/completion` on loopback. A successful response from an OpenAI-compatible endpoint does not identify the model, engine build or accelerator. No adapter currently qualifies a system for a Score v1 ranking.

1. **Ollama** — verify the [generate response](https://docs.ollama.com/api/generate) on each supported build. Require a local model digest, stop reason, input count and an explicit cached count. Test the same input twice. A missing cached count remains unknown.
2. **LM Studio** — retain [native chat](https://lmstudio.ai/docs/developer/rest/chat). Verify the loaded model, engine and effective context. Match the stop reason and cache evidence to the exact request. Keep version-dependent or absent statistics out of comparisons.
3. **MLX-LM** — next candidate for Apple silicon. Exercise [the native stack](https://github.com/ml-explore/mlx-lm) on a pinned model revision with a known tokenizer. Measure unified memory separately. A GGUF and an MLX conversion remain distinct identities.
4. **vLLM** — next candidate for a Linux GPU host. Exercise [the serving API](https://docs.vllm.ai/en/latest/serving/openai_compatible_server/) with fixed concurrency, tensor parallelism and prefix-cache settings. Keep throughput under concurrent load separate from a single-user run.

For each candidate, record a natural stop, output cap, deadline, cold and warm cache and unavailable metadata. Confirm local-only behavior, abort, release of resources, JSON and MCP compatibility, and repeat on native hardware. Admit descriptive diagnostics first. Ranking requires a separate controlled campaign.

LM Studio notes:
- MetriLLM now uses LM Studio's native REST API, including `/api/v1/chat` for inference and `/api/v1/models` for primary model discovery.
- The previous OpenAI-compatible inference endpoint `/v1/chat/completions` has been removed from the LM Studio runtime adapter.
- Model discovery still uses LM Studio model listing endpoints because they expose inventory/runtime metadata needed by the CLI.

Shared stream stall timeout:
- MetriLLM uses one cross-backend stream watchdog flag: `--stream-stall-timeout-ms`.
- The matching environment variable is `METRILLM_STREAM_STALL_TIMEOUT_MS`.
- Default is `30000` ms for all three runtimes; `0` disables the watchdog.

## llama.cpp

Start [llama-server](https://github.com/ggml-org/llama.cpp/tree/master/tools/server)
with a GGUF chat model, then use the model ID listed by MetriLLM.

```sh
llama-server -m /path/to/model.gguf --host 127.0.0.1 -c 8192
metrillm list --backend llama-cpp
metrillm bench --backend llama-cpp --model '<listed-model-id>'
```

The CLI and MCP accept `llamacpp` as an alias and save results under
`llama-cpp`. `LLAMA_CPP_BASE_URL` accepts an HTTP origin on `127.0.0.1` or
`[::1]`. If the server requires authentication, set `LLAMA_CPP_API_KEY`.
Use a llama-server process running on the benchmark machine. A loopback proxy
can forward requests to another machine and does not establish hardware provenance.

- Discovery uses the server's model IDs. Single-model servers report the served
  model and router servers report which models are loaded.
- Token counts and decode duration use the server's usage and timings when
  supplied. Otherwise, throughput can use client timing and estimated tokens.
  TTFT includes the wait for the first visible text. The tokenizer, chat
  template, server settings and prompt cache can affect comparisons.
- Model load time and per-model memory are unavailable. GGUF file size is an
  inventory detail. Host memory and CPU readings describe the benchmark machine.
- Non-thinking runs request `reasoning_effort: "none"` and fail if the response
  exposes thinking content. Behavior depends on the chat template and server
  version. For thinking benchmarks, configure the model and server to enable
  thinking and run with `--thinking`.
- llama-server controls keep-alive. MetriLLM can request unloading in router mode.
- Use `--share` on a full interactive run to publish an unranked result.
  JSON mode keeps results local. Scores stay out of public rankings because
  server memory and context settings can differ between runtimes.

## Model Formats

Common examples MetriLLM may encounter:

| Format      | Extension      | Quantization    | Typical Use                  |
|-------------|----------------|-----------------|------------------------------|
| GGUF        | `.gguf`        | Q4_K_M, Q5_K_M | CPU + GPU offload (llama.cpp)|
| MLX         | `.safetensors` | 4-bit, 8-bit   | Apple Silicon native (MLX)   |
| Safetensors | `.safetensors` | FP16, BF16      | GPU inference (vLLM, TGI)    |
| ONNX        | `.onnx`        | INT8, FP16      | Cross-platform optimized     |
| GGML        | varies         | legacy / mixed  | Older llama-family runtimes  |

MetriLLM stores the exact runtime-reported format when available. If the backend cannot provide a trustworthy format, the result is stored as `unknown` rather than guessed.

## Architecture

### LLMRuntime Interface

```typescript
export interface LLMRuntime {
  name: string;              // "ollama" | "lm-studio" | "llama-cpp"
  modelFormat?: string;      // runtime default format hint (not the exact per-model saved format)
  generate(...): Promise<GenerateResult>;
  generateStream(...): Promise<GenerateResult>;
  listModels(): Promise<OllamaModel[]>;
  listRunningModels(): Promise<OllamaRunningModel[]>;
  getVersion(): Promise<string>;
  unloadModel(model: string): Promise<void>;
  setKeepAlive(keepAlive?: KeepAliveValue): void;
  abort(): void;
}
```

### Runtime Selection

```typescript
import { setRuntime, getRuntime, getRuntimeName, getRuntimeModelFormat } from "./core/runtime.js";

// Default: OllamaRuntime
// Switch backend:
setRuntime(new LMStudioRuntime());

// Access backend info:
getRuntimeName();        // "lm-studio"
getRuntimeModelFormat(); // runtime default hint, e.g. "gguf"
```

## Database Schema

Two columns in the `benchmarks` table store backend information:

```sql
runtime_backend text not null default 'ollama'   -- indexed
model_format    text not null default 'gguf'      -- indexed
```

These are populated from `RunMetadata.runtimeBackend` and `RunMetadata.modelFormat` during upload.

## Adding a New Backend — Checklist

1. **Create runtime class** — `src/core/<backend>-runtime.ts` implementing `LLMRuntime`
   - Set `name` to the backend identifier (e.g. `"lm-studio"`)
   - Set `modelFormat` to the default format (e.g. `"gguf"`)
   - Implement all interface methods (generate, listModels, etc.)

2. **Create client module** — `src/core/<backend>-client.ts` for low-level API calls

3. **Register in factory** — Add the backend to the runtime factory in `src/core/runtime.ts`

4. **Add CLI option** — `--backend <name>` in `src/cli-main.ts` and the interactive menu

5. **Populate metadata** — `getRuntimeName()` is auto-populated via the runtime proxy; exact `modelFormat` should come from per-model runtime metadata when available

6. **Add tests** — Unit tests for the new runtime, integration test with mocked API

7. **Update types** — Extend `SUPPORTED_RUNTIME_BACKENDS` in `src/types.ts` and check MCP runtime validation

8. **Update companion site** — Mirror type changes in `metrillm-web`

### Database requirements for unranked runs

If your self-hosted database uses the March integer version of `get_rank`, apply
[the rank correction](self-hosted-rank.sql) so unranked runs don't affect either
percentile. The hosted database already filters missing scores. Its
[history migration](hosted-history.sql) targets the June policies and Supabase
Auth. Do not replay it against the March schema. Require a null global score
for llama.cpp uploads. Accept null memory only for an explicitly unavailable
measurement. Give llama-server a public name with `--alias` before sharing.
