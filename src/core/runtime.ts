import {
  isRuntimeBackend,
  isLocalOnlyBackend,
  normalizeRuntimeBackend,
  type OllamaModel,
  type OllamaRunningModel,
  type RuntimeBackend,
} from "../types.js";
export { normalizeRuntimeBackend, SUPPORTED_RUNTIME_BACKENDS, type RuntimeBackend } from "../types.js";
import type { GenerateResult, KeepAliveValue, StreamCallbacks } from "./ollama-client.js";
import * as ollamaClient from "./ollama-client.js";
import * as lmStudioClient from "./lm-studio-client.js";
import * as llamaCppClient from "./llama-cpp-client.js";

export interface GenerateOptions {
  temperature?: number;
  top_p?: number;
  seed?: number;
  num_predict?: number;
  keep_alive?: KeepAliveValue;
  think?: boolean;
  stall_timeout_ms?: number;
}

export interface LLMRuntime {
  name: string;
  modelFormat?: string; // default "gguf"
  generate(model: string, prompt: string, opts?: GenerateOptions): Promise<GenerateResult>;
  generateStream(
    model: string,
    prompt: string,
    callbacks?: StreamCallbacks,
    opts?: GenerateOptions
  ): Promise<GenerateResult>;
  listModels(): Promise<OllamaModel[]>;
  listRunningModels(): Promise<OllamaRunningModel[]>;
  getVersion(): Promise<string>;
  unloadModel(model: string): Promise<void>;
  setKeepAlive(keepAlive?: KeepAliveValue): void;
  abort(): void;
}

const RUNTIME_LABELS: Record<RuntimeBackend, string> = {
  ollama: "Ollama",
  "lm-studio": "LM Studio",
  "llama-cpp": "llama.cpp",
  "mlx-lm": "MLX-LM",
  vllm: "vLLM",
};

class OllamaRuntime implements LLMRuntime {
  name = "ollama";
  modelFormat = "gguf";

  generate(model: string, prompt: string, opts?: GenerateOptions): Promise<GenerateResult> {
    return ollamaClient.generate(model, prompt, opts);
  }

  generateStream(
    model: string,
    prompt: string,
    callbacks?: StreamCallbacks,
    opts?: GenerateOptions
  ): Promise<GenerateResult> {
    return ollamaClient.generateStream(model, prompt, callbacks, opts);
  }

  listModels(): Promise<OllamaModel[]> {
    return ollamaClient.listModels();
  }

  listRunningModels(): Promise<OllamaRunningModel[]> {
    return ollamaClient.listRunningModels();
  }

  getVersion(): Promise<string> {
    return ollamaClient.getOllamaVersion();
  }

  unloadModel(model: string): Promise<void> {
    return ollamaClient.unloadModel(model);
  }

  setKeepAlive(keepAlive?: KeepAliveValue): void {
    ollamaClient.setDefaultKeepAlive(keepAlive);
  }

  abort(): void {
    ollamaClient.abortOngoingRequests();
  }
}

class LMStudioRuntime implements LLMRuntime {
  name: RuntimeBackend = "lm-studio";
  modelFormat = "gguf";

  generate(model: string, prompt: string, opts?: GenerateOptions): Promise<GenerateResult> {
    return lmStudioClient.generate(model, prompt, opts);
  }

  generateStream(
    model: string,
    prompt: string,
    callbacks?: StreamCallbacks,
    opts?: GenerateOptions
  ): Promise<GenerateResult> {
    return lmStudioClient.generateStream(model, prompt, callbacks, opts);
  }

  listModels(): Promise<OllamaModel[]> {
    return lmStudioClient.listModels();
  }

  listRunningModels(): Promise<OllamaRunningModel[]> {
    return lmStudioClient.listRunningModels();
  }

  getVersion(): Promise<string> {
    return lmStudioClient.getLMStudioVersion();
  }

  unloadModel(model: string): Promise<void> {
    return lmStudioClient.unloadModel(model);
  }

  setKeepAlive(keepAlive?: KeepAliveValue): void {
    lmStudioClient.setDefaultKeepAlive(keepAlive);
  }

  abort(): void {
    lmStudioClient.abortOngoingRequests();
  }
}

class LlamaCppRuntime implements LLMRuntime {
  name: RuntimeBackend = "llama-cpp";
  modelFormat = "gguf";

  generate(model: string, prompt: string, opts?: GenerateOptions): Promise<GenerateResult> {
    return llamaCppClient.generate(model, prompt, opts);
  }

  generateStream(
    model: string,
    prompt: string,
    callbacks?: StreamCallbacks,
    opts?: GenerateOptions
  ): Promise<GenerateResult> {
    return llamaCppClient.generateStream(model, prompt, callbacks, opts);
  }

  listModels(): Promise<OllamaModel[]> {
    return llamaCppClient.listModels();
  }

  listRunningModels(): Promise<OllamaRunningModel[]> {
    return llamaCppClient.listRunningModels();
  }

  getVersion(): Promise<string> {
    return llamaCppClient.getLlamaCppVersion();
  }

  unloadModel(model: string): Promise<void> {
    return llamaCppClient.unloadModel(model);
  }

  setKeepAlive(): void {
    // llama-server controls keep-alive at the server level.
  }

  abort(): void {
    llamaCppClient.abortOngoingRequests();
  }
}

let activeRuntime: LLMRuntime = new OllamaRuntime();

function createRuntime(backend: RuntimeBackend): LLMRuntime {
  if (isLocalOnlyBackend(backend)) {
    return {
      name: backend,
      modelFormat: "unknown",
      generate: (model, prompt, opts) => llamaCppClient.generate(model, prompt, opts, backend),
      generateStream: (model, prompt, callbacks, opts) =>
        llamaCppClient.generateStream(model, prompt, callbacks, opts, backend),
      listModels: () => llamaCppClient.fetchSingleServerModels(backend),
      // A catalog entry does not imply the model is resident. The server owns its lifecycle.
      listRunningModels: async () => [],
      getVersion: async () => "unknown",
      unloadModel: async () => {},
      setKeepAlive: () => {},
      abort: llamaCppClient.abortOngoingRequests,
    };
  }
  if (backend === "lm-studio") return new LMStudioRuntime();
  if (backend === "llama-cpp") return new LlamaCppRuntime();
  return new OllamaRuntime();
}

export function setRuntimeByName(backend?: string): RuntimeBackend {
  const normalized = normalizeRuntimeBackend(backend);
  if (activeRuntime.name === normalized) return normalized;
  activeRuntime = createRuntime(normalized);
  return normalized;
}

export function getRuntime(): LLMRuntime {
  return activeRuntime;
}

export function setRuntime(runtime: LLMRuntime): void {
  activeRuntime = runtime;
}

export function getRuntimeDisplayName(runtimeName: string = activeRuntime.name): string {
  return isRuntimeBackend(runtimeName) ? RUNTIME_LABELS[runtimeName] : runtimeName;
}

export function getRuntimeModelInstallHint(runtimeName: string = activeRuntime.name): string {
  if (runtimeName === "lm-studio") {
    return "Download/select a model in LM Studio, then load it in the local server.";
  }
  if (runtimeName === "ollama") {
    return "Pull one with: ollama pull <model>";
  }
  if (runtimeName === "llama-cpp") {
    return "Start llama-server with a GGUF model: llama-server -m <model>.gguf";
  }
  if (runtimeName === "mlx-lm") return "Start mlx_lm.server --model <local-model> --host 127.0.0.1";
  if (runtimeName === "vllm") return "Start vllm serve <local-model> --host 127.0.0.1";
  return "Add at least one model in your selected runtime.";
}

export function getRuntimeSetupHints(runtimeName: string = activeRuntime.name): string[] {
  if (runtimeName === "lm-studio") {
    return [
      "Start LM Studio local server (Developer tab -> Local Server).",
      "Optionally set LM_STUDIO_BASE_URL if your server is not on http://127.0.0.1:1234.",
    ];
  }
  if (runtimeName === "ollama") {
    return [
      "Start it with:  ollama serve",
      "Install it at:  https://ollama.com",
    ];
  }
  if (runtimeName === "llama-cpp") {
    return [
      "Start llama-server with a GGUF model: llama-server -m <model>.gguf -c 8192",
      "Set LLAMA_CPP_BASE_URL to an HTTP loopback origin if you changed the default http://127.0.0.1:8080.",
    ];
  }
  if (isLocalOnlyBackend(runtimeName)) return [getRuntimeModelInstallHint(runtimeName)];
  return ["Verify the runtime is reachable and configured correctly."];
}

// ── Proxy exports (drop-in replacements for ollama-client imports) ──

export function generate(
  model: string,
  prompt: string,
  opts?: GenerateOptions
): Promise<GenerateResult> {
  return activeRuntime.generate(model, prompt, opts);
}

export function generateStream(
  model: string,
  prompt: string,
  callbacks?: StreamCallbacks,
  opts?: GenerateOptions
): Promise<GenerateResult> {
  return activeRuntime.generateStream(model, prompt, callbacks, opts);
}

export function listModels(): Promise<OllamaModel[]> {
  return activeRuntime.listModels();
}

export function listRunningModels(): Promise<OllamaRunningModel[]> {
  return activeRuntime.listRunningModels();
}

export function getRuntimeVersion(): Promise<string> {
  return activeRuntime.getVersion();
}

export function unloadModel(model: string): Promise<void> {
  return activeRuntime.unloadModel(model);
}

export function setRuntimeKeepAlive(keepAlive?: KeepAliveValue): void {
  activeRuntime.setKeepAlive(keepAlive);
}

export function abortOngoingRequests(): void {
  activeRuntime.abort();
}

export function getRuntimeName(): string {
  return activeRuntime.name;
}

export function getRuntimeModelFormat(): string {
  return activeRuntime.modelFormat ?? "gguf";
}

export async function resolveRuntimeModel(model: string): Promise<OllamaModel | null> {
  if (activeRuntime.name === "lm-studio") {
    return lmStudioClient.resolveModel(model);
  }

  const knownModels = await activeRuntime.listModels();
  const matchedModel = knownModels.find((candidate) => candidate.name === model);
  if (matchedModel) return matchedModel;
  return {
    name: model,
    size: 0,
    modelFormat: activeRuntime.modelFormat ?? "gguf",
  };
}

// Re-export types from ollama-client for convenience
export type { GenerateResult, KeepAliveValue, StreamCallbacks } from "./ollama-client.js";
