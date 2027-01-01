# Multi-Backend Architecture

MetriLLM supports multiple LLM inference backends through the `LLMRuntime` interface. Two dimensions affect benchmark scores:

- **Runtime backend** — the inference engine (Ollama, LM Studio, llama.cpp, MLX-LM, vLLM)
- **Model format** — the weight format reported by the runtime (for example: GGUF, MLX, Safetensors, ONNX, GGML)

These are independent: a single backend (e.g. LM Studio) can serve both GGUF and MLX models.

## Supported Backends

| Backend    | Format(s)          | API             | Default Port | Detection       |
|------------|--------------------|-----------------|--------------|-----------------|
| Ollama     | GGUF               | REST `/api`     | 11434        | `ollama serve`  |
| LM Studio  | Runtime-dependent  | Native REST     | 1234         | `/api/v1/models`|
| llama.cpp  | GGUF               | Chat completions | 8080        | `/models`, `/v1/models` |
| MLX-LM | Unknown | Chat completions | 8080 | `/v1/models` |
| vLLM | Unknown | Chat completions | 8000 | `/v1/models` |

### Diagnostic coverage and expansion

The separate [offline document pilot](../README.md#offline-document-pilot-source-checkout) uses llama.cpp's native `/completion` on loopback. A successful response from an OpenAI-compatible endpoint does not identify the model, engine build or accelerator. No adapter currently qualifies a system for a Score v1 ranking.

1. **Ollama** — verify the [generate response](https://docs.ollama.com/api/generate) on each supported build. Require a local model digest, stop reason, input count and an explicit cached count. Test the same input twice. A missing cached count remains unknown.
2. **LM Studio** — retain [native chat](https://lmstudio.ai/docs/developer/rest/chat). Verify the loaded model, engine and effective context. Match the stop reason and cache evidence to the exact request. Keep version-dependent or absent statistics out of comparisons.
3. **MLX-LM** — local diagnostics on Apple silicon. Exercise [the native stack](https://github.com/ml-explore/mlx-lm) on a pinned model revision with a known tokenizer. Measure unified memory separately. A GGUF and an MLX conversion remain distinct identities.
4. **vLLM** — local diagnostics on a Linux GPU host. Exercise [the serving API](https://docs.vllm.ai/en/latest/serving/openai_compatible_server/) with fixed concurrency, tensor parallelism and prefix-cache settings. Keep throughput under concurrent load separate from a single-user run.

For each candidate, record a natural stop, output cap, deadline, cold and warm cache and unavailable metadata. Confirm local-only behavior, abort, release of resources, JSON and MCP compatibility, and repeat on native hardware. Admit descriptive diagnostics first. Ranking requires a separate controlled campaign.

LM Studio notes:
- MetriLLM now uses LM Studio's native REST API, including `/api/v1/chat` for inference and `/api/v1/models` for primary model discovery.
- The previous OpenAI-compatible inference endpoint `/v1/chat/completions` has been removed from the LM Studio runtime adapter.
- Model discovery still uses LM Studio model listing endpoints because they expose inventory/runtime metadata needed by the CLI.

Shared stream stall timeout:
- MetriLLM uses one cross-backend stream watchdog flag: `--stream-stall-timeout-ms`.
- The matching environment variable is `METRILLM_STREAM_STALL_TIMEOUT_MS`.
- Default is `30000` ms for all runtimes; `0` disables the watchdog.

## Local diagnostics

Start **one** server with a model already on disk. MLX-LM and llama.cpp both default to port 8080. Verify the process behind the port before using the CLI, especially if you set a bearer token. A compatible endpoint cannot prove which engine is running.

```bash
# MLX-LM 0.32.2 scans the Hugging Face cache even when serving a local directory.
export HF_HUB_CACHE="${HF_HUB_CACHE:-${HF_HOME:-$HOME/.cache/huggingface}/hub}"
mkdir -p "$HF_HUB_CACHE"
HF_HUB_OFFLINE=1 mlx_lm.server --host 127.0.0.1 --model /path/to/local-model
# Linux GPU
HF_HUB_OFFLINE=1 vllm serve /path/to/local-model --host 127.0.0.1
```

In another terminal, use the matching backend and copy one exact ID from the list.

```bash
metrillm list --backend mlx-lm
metrillm bench --backend mlx-lm --model '<listed-id>' --perf-only
metrillm list --backend vllm
metrillm bench --backend vllm --model '<listed-id>' --perf-only
```

Remove `--perf-only` for the historical quality exercises. Use `--thinking` (MCP `thinking: true`) for reasoning models that ignore the template setting. Set `MLX_LM_BASE_URL` or `VLLM_BASE_URL` to an HTTP origin on 127.0.0.1 or [::1], without a path. Each connector reads only its own optional bearer token (`MLX_LM_API_KEY` or `VLLM_API_KEY`).

The MLX-LM catalog can include cached models. For vLLM, the CLI exposes only the first served ID. A [secondary alias](https://github.com/vllm-project/vllm/blob/main/vllm/config/model.py) can return the first name in a response, preventing exact identity checks. A benchmark requires `--model` with one advertised ID. The CLI leaves model loading, eviction and cache policy to the server. It records the selected backend, leaves format and version unknown and marks load time and resident memory unavailable. Throughput based on streamed text timing is an estimate. If no performance prompt produces visible text, the run stops without a score because time to first visible token is unavailable. These diagnostics cannot be uploaded through the CLI or MCP and do not enter Score v1. Their benchmark runs send no usage events. The interactive menu does not offer these two backends. Both adapters have loopback protocol tests. On Apple silicon, MLX-LM 0.32.2 served a tiny randomly initialized Llama model through discovery, warmup and five performance prompts. On Linux ARM64, vLLM 0.36.0 served a one-layer Llama with random weights on CPU. The 0.4.0 CLI found the model, ran warmup and five performance prompts, flagged missing load time and memory data, and rejected sharing. MCP listed the model, ran a benchmark and read the saved result. These checks cover integration only. CUDA performance and GPU memory reporting remain unverified.

To repeat the Linux check with a local Llama checkpoint that includes a chat template, use the [CPU image](https://docs.vllm.ai/en/stable/getting_started/installation/cpu/) on an ARM64 host. Run the CLI commands above with model ID `tiny-linux`. The test used the following image and memory limits.

```bash
docker run --rm -p 127.0.0.1:8000:8000 --shm-size=1g \
  -v "$MODEL_DIR:/model:ro" -e HF_HUB_OFFLINE=1 -e VLLM_NO_USAGE_STATS=1 \
  -e VLLM_CPU_OMP_THREADS_BIND=nobind -e OMP_NUM_THREADS=3 \
  -e VLLM_ENABLE_V1_MULTIPROCESSING=0 \
  vllm/vllm-openai-cpu@sha256:285fc0a44769c35eb97b5e8f024fd3d7226fa3a59c7fff2a3cfdad77e7838d12 \
  /model --served-model-name tiny-linux --host 0.0.0.0 --port 8000 \
  --dtype float32 --max-model-len 1024 --max-num-seqs 1 --enforce-eager \
  --kv-cache-memory-bytes 33554432
```

The test ran both clients in the server’s isolated network namespace. The example instead publishes the port on host loopback for a locally installed CLI. Use a small checkpoint compatible with CPU attention. The test model had two attention heads of dimension 64.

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
- llama.cpp benchmark runs send no usage events.
- Use `--share` without `--json` on a full run to publish an unranked result.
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
  name: string;              // See SUPPORTED_RUNTIME_BACKENDS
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
import { setRuntimeByName, getRuntimeName, getRuntimeModelFormat } from "./core/runtime.js";

// Default: OllamaRuntime
// Switch backend:
setRuntimeByName("lm-studio");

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

1. **Create runtime class** — in `src/core/runtime.ts`, implementing `LLMRuntime`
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
