import { isDeepStrictEqual } from "node:util";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isLocalOnlyBackend, parseRuntimeBackend, type BenchResult } from "../types.js";

const SUPABASE_URL_DEFAULT = "https://phvvzbgasxobjzjnkewf.supabase.co";
// Public anon key for the official read/insert-only leaderboard project (RLS enforced).
const SUPABASE_ANON_KEY_DEFAULT =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBodnZ6Ymdhc3hvYmp6am5rZXdmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzIyOTMxNTksImV4cCI6MjA4Nzg2OTE1OX0.-Wn0V8f-Uv_x_krNUnjmFRcqfAOPQEVc_Qx1kZ2ppgk";
const SUPABASE_URL_PLACEHOLDER = "https://YOUR_SUPABASE_PROJECT.supabase.co";
const SUPABASE_URL_PLACEHOLDER_ALT = "https://your-project.supabase.co";
const SUPABASE_ANON_KEY_PLACEHOLDER = "YOUR_SUPABASE_ANON_KEY";
const SUPABASE_ANON_KEY_PLACEHOLDER_ALT = "your-supabase-anon-key";
const PUBLIC_RESULT_BASE_URL_DEFAULT = "https://metrillm.dev";
const PUBLIC_RESULT_BASE_URL_PLACEHOLDER = "https://YOUR_DASHBOARD_DOMAIN";
const PUBLIC_RESULT_BASE_URL_PLACEHOLDER_ALT = "https://your-dashboard-domain";

function resolveUploaderConfig(): {
  supabaseUrl: string;
  supabaseAnonKey: string;
  publicResultBaseUrl: string;
} {
  const configuredPublicBaseUrl = process.env.METRILLM_PUBLIC_RESULT_BASE_URL?.trim();
  const publicResultBaseUrl =
    !configuredPublicBaseUrl || hasPlaceholder(configuredPublicBaseUrl)
      ? PUBLIC_RESULT_BASE_URL_DEFAULT
      : configuredPublicBaseUrl;

  return {
    supabaseUrl:
      !process.env.METRILLM_SUPABASE_URL || hasPlaceholder(process.env.METRILLM_SUPABASE_URL)
        ? SUPABASE_URL_DEFAULT
        : process.env.METRILLM_SUPABASE_URL,
    supabaseAnonKey:
      !process.env.METRILLM_SUPABASE_ANON_KEY || hasPlaceholder(process.env.METRILLM_SUPABASE_ANON_KEY)
        ? SUPABASE_ANON_KEY_DEFAULT
        : process.env.METRILLM_SUPABASE_ANON_KEY,
    publicResultBaseUrl,
  };
}

function hasPlaceholder(value: string): boolean {
  const normalized = value.trim();
  if (normalized.length === 0) return true;
  return [
    SUPABASE_URL_PLACEHOLDER,
    SUPABASE_URL_PLACEHOLDER_ALT,
    SUPABASE_ANON_KEY_PLACEHOLDER,
    SUPABASE_ANON_KEY_PLACEHOLDER_ALT,
    PUBLIC_RESULT_BASE_URL_PLACEHOLDER,
    PUBLIC_RESULT_BASE_URL_PLACEHOLDER_ALT,
  ].some((placeholder) => placeholder.toLowerCase() === normalized.toLowerCase());
}

function assertUploaderConfig(config: {
  supabaseUrl: string;
  supabaseAnonKey: string;
}): void {
  const missing: string[] = [];
  if (!config.supabaseUrl.trim()) missing.push("METRILLM_SUPABASE_URL");
  if (!config.supabaseAnonKey.trim()) missing.push("METRILLM_SUPABASE_ANON_KEY");
  if (missing.length > 0) {
    throw new Error(
      `Upload is not configured. Set these variables first: ${missing.join(", ")}`
    );
  }
}

export interface UploadResult {
  alreadyShared?: boolean;
  contactFailed?: boolean;
  id: string;
  url: string;
  rankGlobalPct: number | null;   // e.g. 15 = top 15%
  rankCpuPct: number | null;      // e.g. 8 = top 8% on same CPU
  totalCount: number;
}

export interface UploadBenchOptions {
  skipRank?: boolean;
  submitterEmail?: string;
  confirmPublic?: boolean;
}

function resolveUploadedMemoryPercent(result: BenchResult): number | null {
  return result.performance.memoryFootprintAvailable === false
    ? null
    : result.performance.memoryPercent;
}

function resolveUploadedModelFormat(result: BenchResult): string {
  if (result.metadata.modelFormat?.trim()) return result.metadata.modelFormat;

  const runtimeBackend = result.metadata.runtimeBackend ?? "ollama";
  if (runtimeBackend === "ollama") return "gguf";
  return "unknown";
}

// March 2026 changed exactly these two JSON fields on scored 40/60 runs.
// Accept only the known transition, and compare every other field as usual.
function matchesReweightedResult(stored: BenchResult, retry: BenchResult): boolean {
  const { hardwareFitScore: hw, qualityScore, globalScore, disqualifiers } = retry.fitness;
  if (!qualityScore || globalScore !== Math.round(0.4 * hw + 0.6 * qualityScore.total)) return false;
  const score = Math.round((3 * hw + 7 * qualityScore.total) / 10);
  const verdict = disqualifiers.length || score < 40 ? "NOT RECOMMENDED"
    : score >= 80 ? "EXCELLENT" : score >= 60 ? "GOOD" : "MARGINAL";
  return isDeepStrictEqual(stored, { ...retry, fitness: { ...retry.fitness, globalScore: score, verdict } });
}

export function hasModelPath(model: string): boolean {
  return /[\\/]/.test(model);
}

export async function uploadBenchResult(
  result: BenchResult,
  options: UploadBenchOptions = {}
): Promise<UploadResult> {
  const backend = parseRuntimeBackend(result.metadata.runtimeBackend);
  if (isLocalOnlyBackend(backend)) throw new Error("These results are local only.");
  const isLlamaCpp = backend === "llama-cpp";
  if (isLlamaCpp && options.confirmPublic !== true) {
    throw new Error("Public sharing of llama.cpp results requires confirmPublic: true.");
  }
  if (isLlamaCpp && hasModelPath(result.model)) {
    throw new Error("Set a public model name without a path using llama-server --alias before benchmarking.");
  }
  if (isLlamaCpp) {
    if (!result.quality) throw new Error("Run a full benchmark before sharing a llama.cpp result.");
    result = { ...result, metadata: { ...result.metadata, runtimeBackend: "llama-cpp" } };
  }
  const config = resolveUploaderConfig();
  assertUploaderConfig(config);
  const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey);

  const row = {
    model: result.model,
    parameter_size: result.modelInfo?.parameterSize ?? null,
    quantization: result.modelInfo?.quantization ?? null,
    family: result.modelInfo?.family ?? null,
    thinking_detected: result.modelInfo?.thinkingDetected ?? null,
    tokens_per_second: result.performance.tokensPerSecond,
    ttft_ms: result.performance.ttft,
    memory_percent: resolveUploadedMemoryPercent(result),
    thinking_tokens_estimate: result.performance.thinkingTokensEstimate ?? null,
    verdict: result.fitness.verdict,
    global_score: isLlamaCpp ? null : result.fitness.globalScore,
    hardware_fit_score: result.fitness.hardwareFitScore,
    quality_score: result.fitness.qualityScore?.total ?? null,
    cpu: result.hardware.cpu,
    cpu_cores: result.hardware.cpuCores,
    total_memory_gb: result.hardware.totalMemoryGB,
    gpu: result.hardware.gpu || null,
    os: result.hardware.os,
    arch: result.hardware.arch,
    machine_model: result.hardware.machineModel ?? null,
    power_mode: result.hardware.powerMode ?? null,
    benchmark_spec_version: result.metadata.benchmarkSpecVersion,
    runtime_version: result.metadata.runtimeVersion,
    runtime_backend: isLlamaCpp ? "llama-cpp" : result.metadata.runtimeBackend ?? "ollama",
    model_format: resolveUploadedModelFormat(result),
    raw_log_hash: result.metadata.rawLogHash,
    result: result,
  };

  const { data, error } = await supabase
    .from("benchmarks")
    .insert(row)
    .select("id")
    .single();

  let id: string;
  if (error) {
    if (error.code !== "23505") throw new Error(`Upload failed: ${error.message}`);
    // A retry can follow a committed insert whose response was lost. Never
    // update ownership or contact details on the strength of a public hash.
    const { data: existing, error: lookupError } = await supabase
      .from("benchmarks")
      .select("id, result")
      .eq("raw_log_hash", row.raw_log_hash)
      .maybeSingle();
    if (lookupError || !existing) throw new Error("This benchmark result has already been uploaded.");
    const { submitter: _original, ...stored } = existing.result;
    const { submitter: _retry, ...retry } = JSON.parse(JSON.stringify(result)) as BenchResult;
    const vram = stored.hardware?.gpuVramMB;
    if (typeof vram === "string" && /^\d{1,9}$/.test(vram) && typeof retry.hardware.gpuVramMB === "number") {
      stored.hardware = { ...stored.hardware, gpuVramMB: Number(vram) };
    }
    if (!isDeepStrictEqual(stored, retry) && !matchesReweightedResult(stored, retry)) {
      throw new Error("This run identifier belongs to a different result. No changes were made.");
    }
    id = existing.id;
  } else {
    id = data.id;
  }

  const url = `${config.publicResultBaseUrl.replace(/\/+$/, "")}/result/${id}`;
  const status: Pick<UploadResult, "alreadyShared" | "contactFailed"> = {};
  if (error) {
    status.alreadyShared = true;
  } else if (options.submitterEmail && result.submitter?.emailHash) {
    try {
      const { error: contactError } = await supabase.rpc("upsert_benchmark_lead", {
        p_email: options.submitterEmail,
        p_email_hash: result.submitter.emailHash,
        p_nickname: result.submitter.nickname,
      });
      if (contactError) status.contactFailed = true;
    } catch {
      status.contactFailed = true;
    }
  }

  const rank = await getRank(
    supabase,
    options.skipRank ? null : row.global_score,
    result.hardware.cpu
  );
  return { id, url, ...rank, ...status };
}

async function getRank(
  supabase: SupabaseClient,
  globalScore: number | null,
  cpu: string
): Promise<{ rankGlobalPct: number | null; rankCpuPct: number | null; totalCount: number }> {
  if (globalScore == null) {
    return { rankGlobalPct: null, rankCpuPct: null, totalCount: 0 };
  }

  try {
    const { data, error } = await supabase.rpc("get_rank", {
      p_global_score: globalScore,
      p_cpu: cpu,
    });

    if (error || !data) {
      return { rankGlobalPct: null, rankCpuPct: null, totalCount: 0 };
    }

    const { total_count, better_count, cpu_total, cpu_better } = data;
    const rankGlobalPct =
      total_count > 0 ? Math.max(1, Math.round((better_count + 1) / total_count * 100)) : null;
    const rankCpuPct =
      cpu_total > 0 ? Math.max(1, Math.round((cpu_better + 1) / cpu_total * 100)) : null;

    return { rankGlobalPct, rankCpuPct, totalCount: total_count };
  } catch {
    return { rankGlobalPct: null, rankCpuPct: null, totalCount: 0 };
  }
}
