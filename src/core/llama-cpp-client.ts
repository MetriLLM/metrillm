import { request } from "node:http";
import { Readable } from "node:stream";
import type { OllamaModel, OllamaRunningModel } from "../types.js";
import type { GenerateResult, StreamCallbacks } from "./ollama-client.js";
import type { GenerateOptions } from "./runtime.js";
import { estimateTokenCount, InvalidBenchmarkError } from "../utils.js";

// Shared loopback chat transport. Router operations remain exclusive to llama.cpp.
const servers = {
  "llama-cpp": { prefix: "LLAMA_CPP", port: 8080, label: "llama.cpp" },
  "mlx-lm": { prefix: "MLX_LM", port: 8080, label: "MLX-LM" },
  vllm: { prefix: "VLLM", port: 8000, label: "vLLM" },
};
type Server = keyof typeof servers;
const LLAMA_CPP_INIT_TIMEOUT_MS = 15_000;
const LLAMA_CPP_METADATA_TIMEOUT_MS = 5_000;
const DEFAULT_STREAM_STALL_TIMEOUT_MS = 30_000;
const SHARED_STREAM_STALL_TIMEOUT_ENV = "METRILLM_STREAM_STALL_TIMEOUT_MS";
const activeAbortControllers = new Set<AbortController>();

// ── API response types ─────────────────────────────────────

interface LlamaCppModelMeta {
  n_params?: number;
  size?: number;
}

interface LlamaCppV1Model {
  id?: string;
  meta?: LlamaCppModelMeta | null;
}

interface LlamaCppV1ModelListResponse {
  data?: LlamaCppV1Model[];
}

interface LlamaCppRouterModelStatus {
  value?: string;
}

interface LlamaCppRouterModel {
  id?: string;
  path?: string;
  status?: LlamaCppRouterModelStatus | null;
  meta?: LlamaCppModelMeta | null;
}

interface LlamaCppRouterModelListResponse {
  data?: LlamaCppRouterModel[];
}

interface LlamaCppTimings {
  cache_n?: number;
  prompt_n?: number;
  prompt_ms?: number;
  predicted_n?: number;
  predicted_ms?: number;
}

interface LlamaCppUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
}

interface LlamaCppChatMessage {
  content?: string;
  reasoning_content?: string;
  reasoning?: string;
}

interface LlamaCppChatChoice {
  delta?: LlamaCppChatMessage;
  message?: LlamaCppChatMessage;
}

interface LlamaCppChatCompletionPayload {
  model?: string;
  choices?: LlamaCppChatChoice[];
  usage?: LlamaCppUsage | null;
  timings?: LlamaCppTimings | null;
}

// ── Connection helpers ─────────────────────────────────────

function getBaseUrl(server: Server): URL {
  const { prefix, port } = servers[server];
  const configured = process.env[prefix + "_BASE_URL"]?.trim() || `http://127.0.0.1:${port}`;
  const candidate = configured.includes("://") ? configured : `http://${configured}`;
  const message = `${prefix}_BASE_URL must be an HTTP loopback origin (127.0.0.1 or [::1]).`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error(message);
  }
  if (
    url.protocol !== "http:"
    || (url.hostname !== "127.0.0.1" && url.hostname !== "[::1]")
    || url.username || url.password || url.pathname !== "/" || url.search || url.hash
  ) {
    throw new Error(message);
  }
  return url;
}

function getHeaders(server: Server): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const apiKey = process.env[servers[server].prefix + "_API_KEY"]?.trim();
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

function fetchLocal(path: string, init: RequestInit, signal: AbortSignal, server: Server): Promise<Response> {
  const url = new URL(path, getBaseUrl(server));
  const headers = getHeaders(server);
  if (server === "llama-cpp") return fetch(url.href, { ...init, headers, redirect: "error", signal });

  // Global fetch can route loopback requests and credentials through an environment proxy.
  return new Promise((resolve, reject) => {
    const req = request(url, { method: init.method, headers, signal, agent: false }, res => {
      if (res.statusCode !== 200) {
        res.destroy();
        reject(new Error(`${servers[server].label} request failed (${res.statusCode})`));
        return;
      }
      resolve(new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>));
    });
    req.on("error", reject);
    req.end(init.body);
  });
}

async function withRequest<T>(
  path: string,
  init: RequestInit,
  timeoutMs: number | null,
  label: string,
  consume: (response: Response) => Promise<T>,
  signal?: AbortSignal,
  server: Server = "llama-cpp"
): Promise<T> {
  const controller = new AbortController();
  const timeoutError = new Error(`${label} timed out after ${timeoutMs}ms`);
  const abort = () => controller.abort(signal?.reason);
  signal?.throwIfAborted();
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = timeoutMs === null ? undefined : setTimeout(() => controller.abort(timeoutError), timeoutMs);
  try {
    const response = await fetchLocal(path, init, controller.signal, server);
    try {
      return await consume(response);
    } finally {
      if (!response.bodyUsed) await response.body?.cancel();
    }
  } catch (error) {
    controller.signal.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

function parseNonNegativeInt(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return null;
  return parsed;
}

function resolveStreamStallTimeoutMs(override?: number): number | undefined {
  if (override !== undefined) {
    if (!Number.isFinite(override) || override < 0) return DEFAULT_STREAM_STALL_TIMEOUT_MS;
    return override === 0 ? undefined : Math.trunc(override);
  }

  const configured = process.env[SHARED_STREAM_STALL_TIMEOUT_ENV]?.trim();
  if (!configured) return DEFAULT_STREAM_STALL_TIMEOUT_MS;
  const parsed = parseNonNegativeInt(configured);
  if (parsed === null) return DEFAULT_STREAM_STALL_TIMEOUT_MS;
  return parsed === 0 ? undefined : parsed;
}

// ── Model metadata helpers ─────────────────────────────────

const KNOWN_QUANTIZATIONS = [
  "IQ1_S", "IQ1_M", "IQ1_L", "IQ2_XXS", "IQ2_XS", "IQ2_S", "IQ2_M", "IQ2_L",
  "IQ3_XXS", "IQ3_XS", "IQ3_S", "IQ3_M", "IQ3_L",
  "IQ4_XS", "IQ4_NL", "IQ4_S",
  "Q2_K", "Q3_K_S", "Q3_K_M", "Q3_K_L", "Q4_0", "Q4_1", "Q4_K_S", "Q4_K_M",
  "Q5_0", "Q5_1", "Q5_K_S", "Q5_K_M", "Q6_K", "Q8_0",
  "BF16", "F16", "F32",
] as const;

function inferQuantizationFromModelId(modelId: string): string | undefined {
  for (const token of KNOWN_QUANTIZATIONS) {
    const pattern = new RegExp(`(^|[^A-Z0-9_])${token}(?=$|[^A-Z0-9_])`, "i");
    if (pattern.test(modelId)) return token;
  }
  return undefined;
}

function normalizeModelNumber(value: string): string {
  return value.replace(/\.0+$/, "");
}

function inferParameterSizeFromModelId(modelId: string): string | undefined {
  const id = modelId.toLowerCase();
  const billionMatch = id.match(/\b(\d+(?:\.\d+)?)\s*b\b/);
  if (billionMatch?.[1]) {
    return `${normalizeModelNumber(billionMatch[1])}B`;
  }
  const millionMatch = id.match(/\b(\d+(?:\.\d+)?)\s*m\b/);
  if (millionMatch?.[1]) {
    return `${normalizeModelNumber(millionMatch[1])}M`;
  }
  return undefined;
}

function parameterSizeFromMeta(meta: LlamaCppModelMeta | null | undefined): string | undefined {
  const nParams = meta?.n_params;
  if (typeof nParams !== "number" || !Number.isFinite(nParams) || nParams <= 0) return undefined;
  const billions = nParams / 1e9;
  if (billions >= 1) {
    return `${normalizeModelNumber(billions.toFixed(1))}B`;
  }
  const millions = Math.round(nParams / 1e6);
  return `${millions}M`;
}

function modelSizeBytes(meta: LlamaCppModelMeta | null | undefined): number {
  const size = meta?.size;
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) return 0;
  return Math.trunc(size);
}

function buildModelEntry(
  name: string,
  meta: LlamaCppModelMeta | null | undefined,
  status?: string
): OllamaModel {
  return {
    name,
    size: modelSizeBytes(meta),
    parameterSize: parameterSizeFromMeta(meta) ?? inferParameterSizeFromModelId(name),
    quantization: inferQuantizationFromModelId(name),
    modelFormat: "gguf",
    ...(status ? { runtimeStatus: status } : {}),
  };
}

function isLoadedStatus(status: string | undefined): boolean {
  return status?.trim().toLowerCase() === "loaded";
}

// ── Version / discovery ────────────────────────────────────

export async function getLlamaCppVersion(): Promise<string> {
  try {
    return await withRequest("/props", {}, LLAMA_CPP_METADATA_TIMEOUT_MS, "llama.cpp props", async (resp) => {
      if (!resp.ok) return "unknown";
      const data = (await resp.json()) as { build_info?: string } | null;
      return typeof data?.build_info === "string" ? data.build_info.trim() || "unknown" : "unknown";
    });
  } catch {
    return "unknown";
  }
}

async function fetchRouterModels(): Promise<LlamaCppRouterModel[] | null> {
  return withRequest("/models", {}, LLAMA_CPP_METADATA_TIMEOUT_MS, "llama.cpp router models", async (resp) => {
    if (resp.status === 404 || resp.status === 405) return null;
    if (!resp.ok) throw new Error(`llama.cpp list models failed (${resp.status})`);
    const data = (await resp.json()) as LlamaCppRouterModelListResponse | null;
    if (!Array.isArray(data?.data)) return null;
    return data.data.every((model) => model && typeof model.status?.value === "string") ? data.data : null;
  });
}

export async function fetchSingleServerModels(server: Server = "llama-cpp"): Promise<OllamaModel[]> {
  const label = servers[server].label;
  return withRequest("/v1/models", {}, LLAMA_CPP_INIT_TIMEOUT_MS, `${label} list models`, async (resp) => {
    if (!resp.ok) throw new Error(`${label} list models failed (${resp.status})`);
    const data = (await resp.json()) as LlamaCppV1ModelListResponse | null;
    if (!Array.isArray(data?.data)) throw new Error(`${label} returned an invalid model list`);
    // vLLM replies with its first served name even when a secondary alias is requested.
    // Restrict diagnostics to the primary model until aliases can be verified.
    const models = server === "vllm" ? data.data.slice(0, 1) : data.data;
    return models.flatMap((model): OllamaModel[] => {
      if (typeof model?.id !== "string" || !model.id.trim()) return [];
      if (server === "llama-cpp") return [buildModelEntry(model.id, model.meta)];
      if (/[\x00-\x1f\x7f]/.test(model.id)) return [];
      return [{ name: model.id, size: 0, modelFormat: "unknown", runtimeStatus: "advertised" }];
    });
  }, undefined, server);
}

export async function listModels(): Promise<OllamaModel[]> {
  const routerModels = await fetchRouterModels();
  if (!routerModels) return fetchSingleServerModels();
  return routerModels.flatMap((model) => {
    const name = model.id ?? model.path;
    return typeof name === "string" && name.trim()
      ? [buildModelEntry(name, model.meta, model.status?.value)]
      : [];
  });
}

export async function listRunningModels(): Promise<OllamaRunningModel[]> {
  const models = await listModels();
  return models
    .filter((model) => model.runtimeStatus === undefined || isLoadedStatus(model.runtimeStatus))
    .map((model) => ({ name: model.name, size: 0, vramUsed: 0 }));
}

function chatRequest(model: string, prompt: string, options: GenerateOptions | undefined, stream: boolean, server: Server): RequestInit {
  return {
    method: "POST",
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      temperature: options?.temperature ?? 0,
      max_tokens: options?.num_predict ?? 512,
      stream,
      ...(options?.top_p !== undefined ? { top_p: options.top_p } : {}),
      ...(options?.seed !== undefined ? { seed: options.seed } : {}),
      ...(server !== "llama-cpp" && options?.think !== undefined
        ? { chat_template_kwargs: { enable_thinking: options.think } }
        : options?.think === false ? { reasoning_effort: "none" } : {}),
      ...(stream ? { stream_options: { include_usage: true } } : {}),
    }),
  };
}

function checkChatResponse(resp: Response, server: Server): void {
  if (!resp.ok) throw new Error(`${servers[server].label} request failed (${resp.status})`);
}

// ── Result mapping ─────────────────────────────────────────

function positiveInt(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value < 0) return undefined;
  return Math.trunc(value);
}

function positiveNumber(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return value;
}

interface LlamaCppResultInputs {
  response: string;
  thinking: string;
  usage: LlamaCppUsage | null;
  timings: LlamaCppTimings | null;
  firstTokenTime: number | null;
  lastTokenTime: number | null;
  start: number;
}

function buildGenerateResult(inputs: LlamaCppResultInputs): GenerateResult {
  const { response, thinking, usage, timings, firstTokenTime, lastTokenTime, start } = inputs;
  const totalDuration = Math.max(0, Date.now() - start) * 1e6;

  const reportedCompletion = positiveInt(usage?.completion_tokens) ?? positiveInt(timings?.predicted_n);
  const evalCountEstimated = reportedCompletion === undefined;
  const evalCount =
    reportedCompletion ?? Math.max(1, estimateTokenCount(`${thinking} ${response}`.trim()));

  const promptFromTimings =
    (positiveInt(timings?.prompt_n) ?? 0) + (positiveInt(timings?.cache_n) ?? 0);
  const promptEvalCount = positiveInt(usage?.prompt_tokens) ?? promptFromTimings;

  const promptEvalDurationMs = positiveNumber(timings?.prompt_ms);
  const promptEvalDuration = Math.max(0, Math.round((promptEvalDurationMs ?? 0) * 1e6));

  const predictedMs = positiveNumber(timings?.predicted_ms);
  let evalDurationMs: number;
  if (predictedMs !== undefined && predictedMs > 0) {
    evalDurationMs = predictedMs;
  } else if (firstTokenTime !== null && lastTokenTime !== null && lastTokenTime > firstTokenTime) {
    evalDurationMs = lastTokenTime - firstTokenTime;
  } else {
    evalDurationMs = Date.now() - start;
  }

  return {
    response,
    ...(thinking ? { thinking } : {}),
    totalDuration,
    loadDuration: 0,
    promptEvalCount,
    promptEvalDuration,
    evalCount,
    evalDuration: Math.max(1, Math.round(evalDurationMs * 1e6)),
    ...(evalCountEstimated || !predictedMs ? { evalCountEstimated: true } : {}),
  };
}

function hasThinkingLeakText(response: string): boolean {
  return (
    /^\s*(?:thinking|thought)\s+process\s*:/i.test(response)
    || /\[(?:\/)?THINK(?:ING)?\]/i.test(response)
  );
}

function assertNonThinkingModeRespected(
  model: string,
  think: boolean | undefined,
  response: string,
  reasoning: string,
  server: Server
): void {
  if (think !== false) return;
  if (reasoning.trim().length > 0 || /<think(?:ing)?[\s>]/i.test(response) || hasThinkingLeakText(response)) {
    throw new InvalidBenchmarkError(
      [
        `${servers[server].label} model "${model}" still emitted thinking content while non-thinking mode is requested.`,
        server === "llama-cpp" ? "Restart llama-server with --reasoning off for this model, or benchmark it with --thinking."
          : "Configure the chat template or benchmark with --thinking.",
      ].join(" ")
    );
  }
}

// ── Generation ─────────────────────────────────────────────

function readReasoning(message?: LlamaCppChatMessage): string {
  const text = message?.reasoning_content ?? message?.reasoning;
  return typeof text === "string" ? text : "";
}

function checkReturnedModel(requested: string, returned: unknown, server: Server): void {
  if (returned !== undefined && returned !== requested) {
    throw new InvalidBenchmarkError(`${servers[server].label} returned a different model. Check the server alias with metrillm list --backend ${server}.`);
  }
}

export async function generate(
  model: string,
  prompt: string,
  options?: GenerateOptions,
  server: Server = "llama-cpp"
): Promise<GenerateResult> {
  const start = Date.now();
  const controller = new AbortController();
  activeAbortControllers.add(controller);
  try {
    return await withRequest(
      "/v1/chat/completions", chatRequest(model, prompt, options, false, server),
      // Each benchmark owns its deadline and cancels via abortOngoingRequests.
      null, `${servers[server].label} generation`, async (resp) => {
        checkChatResponse(resp, server);
        const data = (await resp.json()) as LlamaCppChatCompletionPayload | null;
        checkReturnedModel(model, data?.model, server);
        const message = Array.isArray(data?.choices) ? data.choices[0]?.message : undefined;
        if (!message) throw new Error(`${servers[server].label} returned an invalid chat completion`);
        const response = typeof message.content === "string" ? message.content : "";
        const thinking = readReasoning(message);
        assertNonThinkingModeRespected(model, options?.think, response, thinking, server);
        return buildGenerateResult({
          response,
          thinking,
          usage: data?.usage ?? null,
          timings: data?.timings ?? null,
          firstTokenTime: null,
          lastTokenTime: null,
          start,
        });
      },
      controller.signal, server
    );
  } finally {
    activeAbortControllers.delete(controller);
  }
}

export async function generateStream(
  model: string,
  prompt: string,
  callbacks?: StreamCallbacks,
  options?: GenerateOptions,
  server: Server = "llama-cpp"
): Promise<GenerateResult> {
  const start = Date.now();
  const controller = new AbortController();
  activeAbortControllers.add(controller);
  const stallTimeoutMs = resolveStreamStallTimeoutMs(options?.stall_timeout_ms);

  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  const resetStallTimer = () => {
    if (stallTimeoutMs === undefined) return;
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      controller.abort(new Error(`${servers[server].label} stream timed out after ${stallTimeoutMs}ms`));
    }, stallTimeoutMs);
  };

  try {
    resetStallTimer();
    const resp = await fetchLocal(
      "/v1/chat/completions", chatRequest(model, prompt, options, true, server), controller.signal, server
    );
    if (!resp.ok) {
      await resp.body?.cancel();
      checkChatResponse(resp, server);
    }
    if (!resp.body) {
      throw new Error(`${servers[server].label} stream response body is empty`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffered = "";
    let fullResponse = "";
    let fullThinking = "";
    let usage: LlamaCppUsage | null = null;
    let timings: LlamaCppTimings | null = null;
    let firstChunkSeen = false;
    let completed = false;
    let firstTokenTime: number | null = null;
    let lastTokenTime: number | null = null;

    const processLine = (rawLine: string): void => {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) return;
      const dataStr = line.slice(5).trim();
      if (!dataStr) return;
      if (dataStr === "[DONE]") {
        completed = true;
        return;
      }
      const chunk = JSON.parse(dataStr) as LlamaCppChatCompletionPayload | null;
      if (!chunk || typeof chunk !== "object" || "error" in chunk || !Array.isArray(chunk.choices)) {
        throw new Error(`${servers[server].label} returned an invalid stream event`);
      }
      checkReturnedModel(model, chunk.model, server);
      const choice = chunk.choices[0];
      const delta = choice?.delta;
      const content = typeof delta?.content === "string" ? delta.content : "";
      const reasoning = readReasoning(delta);
      if (content || reasoning) {
        const now = Date.now();
        if (firstTokenTime === null) firstTokenTime = now;
        lastTokenTime = now;
      }
      if (reasoning) fullThinking += reasoning;
      if (content) {
        fullResponse += content;
        callbacks?.onToken?.(content);
      }
      if (chunk.usage) usage = chunk.usage;
      if (chunk.timings) timings = chunk.timings;
    };

    while (!completed) {
      const { value, done } = await reader.read();
      if (done) break;
      resetStallTimer();
      if (!firstChunkSeen) {
        firstChunkSeen = true;
        callbacks?.onFirstChunk?.();
      }
      buffered += decoder.decode(value, { stream: true });
      const lines = buffered.split("\n");
      buffered = lines.pop() ?? "";
      for (const rawLine of lines) {
        processLine(rawLine);
        if (completed) break;
      }
    }

    // Flush any pending decoder state for chunk boundaries / multibyte codepoints.
    buffered += decoder.decode();
    if (!completed && buffered.trim().length > 0) {
      processLine(buffered);
    }

    if (!completed) throw new Error(`${servers[server].label} stream ended before [DONE]`);
    void reader.cancel().catch(() => undefined);

    const result = buildGenerateResult({
      response: fullResponse,
      thinking: fullThinking,
      usage,
      timings,
      firstTokenTime,
      lastTokenTime,
      start,
    });
    assertNonThinkingModeRespected(model, options?.think, fullResponse, fullThinking, server);

    callbacks?.onDone?.(result);
    return result;
  } catch (error) {
    controller.signal.throwIfAborted();
    throw error;
  } finally {
    if (stallTimer) clearTimeout(stallTimer);
    controller.abort();
    activeAbortControllers.delete(controller);
  }
}

// ── Model management ───────────────────────────────────────

export async function unloadModel(model: string): Promise<void> {
  await withRequest(
    "/models/unload",
    { method: "POST", body: JSON.stringify({ model }) },
    LLAMA_CPP_INIT_TIMEOUT_MS,
    "llama.cpp unload",
    async (resp) => {
      // Only router mode supports unloading individual models.
      if (resp.ok || resp.status === 404 || resp.status === 405) return;
      throw new Error(`llama.cpp unload failed (${resp.status})`);
    }
  );
}

export function abortOngoingRequests(): void {
  for (const controller of activeAbortControllers) {
    controller.abort();
  }
  activeAbortControllers.clear();
}
