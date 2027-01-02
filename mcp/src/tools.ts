import { HISTORICAL_NOTICE } from "../../src/ui/verdict.js";
import { z } from "zod";
import { lstat, open, readFile, readdir } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, resolve } from "node:path";
import { constants } from "node:fs";
import { parseBenchResult } from "./bench-result-schema.js";
import { homedir } from "node:os";
import {
  listModels,
  getRuntimeDisplayName,
  getRuntimeModelInstallHint,
  setRuntimeByName,
} from "../../src/core/runtime.js";
import { loadConfig } from "../../src/core/store.js";
import { benchCommand } from "../../src/commands/bench.js";
import { uploadBenchResult } from "../../src/core/uploader.js";
import {
  SUPPORTED_RUNTIME_BACKENDS,
  parseRuntimeBackend,
  normalizeRuntimeBackend,
  type BenchResult,
} from "../../src/types.js";

// ── Schemas ──

const SUPPORTED_RUNTIME_INPUTS = [...SUPPORTED_RUNTIME_BACKENDS, "llamacpp"] as const;

const runtimeSchema = z
  .enum(SUPPORTED_RUNTIME_INPUTS)
  .optional()
  .default("ollama")
  .describe("Inference runtime to use (ollama | lm-studio | llama-cpp | mlx-lm | vllm, also llamacpp).");

export const listModelsSchema = z.object({
  runtime: runtimeSchema,
});

export const runBenchmarkSchema = z.object({
  model: z.string().describe("Model name to benchmark (e.g. 'llama3.2:3b', 'qwen2.5:7b')"),
  runtime: runtimeSchema,
  thinking: z.boolean().optional().describe("Allow model reasoning during the benchmark."),
  perfOnly: z
    .boolean()
    .optional()
    .default(false)
    .describe("If true, skip quality benchmarks and only measure speed/memory/TTFT"),
});

export const getResultsSchema = z.object({
  model: z.string().optional().describe("Filter results by model name (substring match)"),
  runtime: runtimeSchema,
});

export const shareResultSchema = z.object({
  resultFile: z
    .string()
    .describe("Absolute path to a benchmark result JSON file inside ~/.metrillm/results/."),
  confirmPublic: z.boolean().optional().describe("Required for llama.cpp. Set to true only after the user agrees to publish this result."),
});

// ── Tool definitions for MCP registration ──

export const toolDefinitions = [
  {
    name: "list_models",
    description:
      "List all LLM models available locally on the inference runtime (e.g. Ollama). " +
      "Returns model name, size, parameter count, quantization, and family.",
    inputSchema: listModelsSchema,
  },
  {
    name: "run_benchmark",
    description:
      "Run a MetriLLM benchmark on a local model. Measures performance (tokens/s, TTFT, memory) " +
      "and optionally quality (reasoning, math, coding, instruction following, structured output, multilingual). " +
      "Returns a historical /100 diagnostic. Reasoning item 43 has a known answer key error. Warning: benchmarks take 30s to 5+ minutes depending on model size.",
    inputSchema: runBenchmarkSchema,
  },
  {
    name: "get_results",
    description:
      "Retrieve previously saved benchmark results from ~/.metrillm/results/. " +
      "Optionally filter by model name. Returns summaries and local file paths. Legacy verdicts are historical diagnostics.",
    inputSchema: getResultsSchema,
  },
  {
    name: "share_result",
    description:
      "Publish a benchmark result only with explicit user consent. For llama.cpp, set confirmPublic to true after consent. The result is unranked. " +
      "Uses official upload defaults; METRILLM_* environment variables can override for self-hosted deployments. " +
      "The resultFile must be an absolute path to a JSON file in ~/.metrillm/results/.",
    inputSchema: shareResultSchema,
  },
] as const;

// ── Helpers ──

const RESULTS_DIR = join(homedir(), ".metrillm", "results");

// ── Mutex for benchmark serialization ──
// The CLI uses a singleton runtime — concurrent benchmarks would corrupt results.
let benchLock: Promise<void> = Promise.resolve();

function withBenchLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = benchLock;
  let resolve: () => void;
  benchLock = new Promise<void>((r) => { resolve = r; });
  return prev.then(fn).finally(() => resolve!());
}

// ── Tool handlers ──

export async function handleListModels(
  args: z.infer<typeof listModelsSchema>
): Promise<string> {
  const runtime = normalizeRuntimeBackend(args.runtime);
  return withBenchLock(async () => {
    setRuntimeByName(runtime);
    const runtimeDisplayName = getRuntimeDisplayName(runtime);
    const runtimeModelHint = getRuntimeModelInstallHint(runtime);

    const models = await listModels();

    if (models.length === 0) {
      return JSON.stringify({
        models: [],
        message: `No models found on ${runtimeDisplayName}. ${runtimeModelHint}`,
      });
    }

    return JSON.stringify({
      models: models.map((m) => ({
        name: m.name,
        size: m.size,
        parameterSize: m.parameterSize ?? null,
        quantization: m.quantization ?? null,
        family: m.family ?? null,
      })),
      count: models.length,
    });
  });
}

export async function handleRunBenchmark(
  args: z.infer<typeof runBenchmarkSchema>
): Promise<string> {
  const runtime = normalizeRuntimeBackend(args.runtime);
  const runtimeDisplayName = getRuntimeDisplayName(runtime);

  return withBenchLock(async () => {
  setRuntimeByName(runtime);
  const outcome = await benchCommand({
    model: args.model,
    backend: runtime,
    perfOnly: args.perfOnly,
    thinking: args.thinking,
    json: true, // suppress all UI output
    share: false, // never auto-share from MCP
    telemetry: (await loadConfig()).telemetry === true,
    setExitCode: false,
  });

  if (outcome.error || outcome.failedModels.length > 0) {
    return JSON.stringify({
      success: false,
      error: outcome.error ?? `Benchmark failed for: ${outcome.failedModels.join(", ")}`,
      failedModels: outcome.failedModels,
    });
  }

  if (outcome.results.length === 0) {
    return JSON.stringify({
      success: false,
      error: `No results produced. Is ${runtimeDisplayName} running?`,
    });
  }

  const result = outcome.results[0];
  return JSON.stringify({
    success: true,
    notice: HISTORICAL_NOTICE,
    model: result.model,
    verdict: result.fitness.verdict,
    globalScore: result.fitness.globalScore,
    performance: {
      tokensPerSecond: result.performance.tokensPerSecond,
      ttftMs: result.performance.ttft,
      memoryUsedGB: result.performance.memoryFootprintAvailable === false ? null : result.performance.memoryUsedGB,
      memoryPercent: result.performance.memoryFootprintAvailable === false ? null : result.performance.memoryPercent,
    },
    performanceScore: result.fitness.performanceScore,
    qualityScore: result.fitness.qualityScore,
    interpretation: result.fitness.interpretation,
    savedLocally: true,
  });
  }); // end withBenchLock
}

export async function handleGetResults(
  args: z.infer<typeof getResultsSchema>
): Promise<string> {
  const runtime = normalizeRuntimeBackend(args.runtime);

  let files: string[];
  try {
    files = await readdir(RESULTS_DIR);
  } catch {
    return JSON.stringify({ results: [], message: "No results directory found (~/.metrillm/results/)" });
  }

  const jsonFiles = files.filter((f) => f.endsWith(".json")).sort();

  if (jsonFiles.length === 0) {
    return JSON.stringify({ results: [], message: "No benchmark results found." });
  }

  const results: Array<{
    file: string;
    model: string;
    verdict: string;
    globalScore: number | null;
    tokensPerSecond: number;
    timestamp: string;
  }> = [];

  for (const file of jsonFiles) {
    try {
      const content = await readFile(join(RESULTS_DIR, file), "utf8");
      const result = JSON.parse(content) as BenchResult;

      // Results without runtime metadata were produced by Ollama.
      const resultRuntime = parseRuntimeBackend(result.metadata?.runtimeBackend ?? "ollama");
      if (resultRuntime !== runtime) {
        continue;
      }

      if (args.model && !result.model.toLowerCase().includes(args.model.toLowerCase())) {
        continue;
      }

      results.push({
        file: join(RESULTS_DIR, file),
        model: result.model,
        verdict: result.fitness.verdict,
        globalScore: result.fitness.globalScore,
        tokensPerSecond: result.performance.tokensPerSecond,
        timestamp: result.timestamp,
      });
    } catch {
      // Skip malformed files
    }
  }

  return JSON.stringify({ results, count: results.length, notice: HISTORICAL_NOTICE });
}

export async function handleShareResult(
  args: z.infer<typeof shareResultSchema>
): Promise<string> {
  const file = resolve(args.resultFile);
  if (!isAbsolute(args.resultFile) || dirname(file) !== resolve(RESULTS_DIR) || extname(file) !== ".json") {
    throw new Error("Choose a JSON file directly inside the MetriLLM results directory.");
  }
  // Windows does not implement O_NOFOLLOW. Compare the open handle with
  // the directory entry as well, so a replacement cannot change the target.
  const entry = await lstat(file, { bigint: true });
  if (!entry.isFile()) throw new Error("Choose a regular file, not a link.");
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let result: BenchResult;
  try {
    const stat = await handle.stat({ bigint: true });
    if (stat.dev !== entry.dev || stat.ino !== entry.ino) throw new Error("Result file changed.");
    if (!stat.isFile() || stat.size > 5 * 1024 * 1024) throw new Error("Invalid benchmark file.");
    result = parseBenchResult(JSON.parse(await handle.readFile("utf8")));
  } finally {
    await handle.close();
  }

  const uploaded = await uploadBenchResult(result, { confirmPublic: args.confirmPublic });

  return JSON.stringify({
    success: true,
    alreadyShared: uploaded.alreadyShared ?? false,
    id: uploaded.id,
    url: uploaded.url,
    rankGlobalPct: uploaded.rankGlobalPct,
    rankCpuPct: uploaded.rankCpuPct,
    totalCount: uploaded.totalCount,
  });
}
