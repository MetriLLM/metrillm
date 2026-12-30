import { parseBenchResult } from "../mcp/src/bench-result-schema.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BenchResult } from "../src/types.js";

const {
  createClientMock,
  fromMock,
  insertMock,
  selectMock,
  singleMock,
  lookupMock,
  rpcMock,
} = vi.hoisted(() => ({
  createClientMock: vi.fn(),
  fromMock: vi.fn(),
  insertMock: vi.fn(),
  selectMock: vi.fn(),
  singleMock: vi.fn(),
  lookupMock: vi.fn(),
  rpcMock: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

function sampleResult(): BenchResult {
  return {
    model: "qwen2.5:7b",
    modelInfo: {
      parameterSize: "7B",
      quantization: "Q4_K_M",
      family: "qwen",
    },
    hardware: {
      cpu: "CPU",
      cpuCores: 8,
      cpuPCores: null,
      cpuECores: null,
      cpuFreqGHz: null,
      totalMemoryGB: 32,
      freeMemoryGB: 18,
      memoryType: null,
      swapTotalGB: 4,
      swapUsedGB: 0,
      gpu: "GPU",
      gpuCores: null,
      gpuVramMB: null,
      os: "TestOS",
      arch: "arm64",
    },
    performance: {
      tokensPerSecond: 42.5,
      ttft: 950,
      loadTime: 1800,
      totalTokens: 600,
      promptTokens: 200,
      completionTokens: 400,
      memoryUsedGB: 10.2,
      memoryPercent: 31.9,
      memoryHostPercent: 72.4,
    },
    quality: null,
    fitness: {
      verdict: "GOOD",
      globalScore: null,
      hardwareFitScore: 70,
      performanceScore: { total: 70, speed: 30, ttft: 20, memory: 20 },
      qualityScore: null,
      categoryLabels: null,
      disqualifiers: [],
      warnings: [],
      interpretation: "ok",
      tuning: {
        profile: "BALANCED",
        speed: { excellent: 30, good: 16, marginal: 7, hardMin: 5 },
        ttft: { excellentMs: 1000, goodMs: 2200, marginalMs: 5000, hardMaxMs: 15000 },
        loadTimeHardMaxMs: 180000,
      },
    },
    timestamp: "2026-02-28T18:00:00.000Z",
    metadata: {
      benchmarkSpecVersion: "0.1.0",
      promptPackVersion: "0.1.0",
      runtimeVersion: "0.5.12",
      rawLogHash: "abc123",
    },
  };
}

describe("uploadBenchResult", () => {
  it("rejects unexpected data in an otherwise shareable MCP result", () => {
    const saved = sampleResult();
    saved.hardware.gpuVramMB = 4095.5;
    expect(parseBenchResult(saved)).toEqual(saved);
    expect(() => parseBenchResult({ ...saved, privateNote: "private" })).toThrow("Invalid benchmark file");
  });

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    delete process.env.NODE_ENV;
    process.env.METRILLM_SUPABASE_URL = "https://example.supabase.co";
    process.env.METRILLM_SUPABASE_ANON_KEY = "anon-key";
    process.env.METRILLM_PUBLIC_RESULT_BASE_URL = "https://metrillm.dev";

    selectMock.mockReturnValue({ single: singleMock });
    insertMock.mockReturnValue({ select: selectMock });
    lookupMock.mockResolvedValue({ data: null, error: null });
    fromMock.mockReturnValue({
      insert: insertMock,
      select: () => ({ eq: () => ({ maybeSingle: lookupMock }) }),
    });
    rpcMock.mockResolvedValue({ data: null, error: { message: "not found" } });
    createClientMock.mockReturnValue({ from: fromMock, rpc: rpcMock });
  });

  it("uploads benchmark row and returns hosted URL", async () => {
    singleMock.mockResolvedValueOnce({ data: { id: "row-1" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    const out = await uploadBenchResult(sampleResult());

    expect(fromMock).toHaveBeenCalledWith("benchmarks");
    expect(insertMock).toHaveBeenCalledTimes(1);
    const inserted = insertMock.mock.calls[0][0] as Record<string, unknown>;
    expect(inserted.model).toBe("qwen2.5:7b");
    expect(inserted.parameter_size).toBe("7B");
    expect(inserted.memory_percent).toBe(31.9);
    expect(inserted.machine_model).toBeNull();
    expect(inserted.power_mode).toBeNull();
    expect(inserted.thinking_detected).toBeNull();
    expect(inserted.thinking_tokens_estimate).toBeNull();
    expect(out).toEqual({
      id: "row-1",
      url: "https://metrillm.dev/result/row-1",
      rankGlobalPct: null,
      rankCpuPct: null,
      totalCount: 0,
    });
  });

  it("uploads null memory_percent when the model footprint is unavailable", async () => {
    singleMock.mockResolvedValueOnce({ data: { id: "row-no-memory" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    await uploadBenchResult({
      ...sampleResult(),
      performance: {
        ...sampleResult().performance,
        memoryPercent: 0,
        memoryFootprintAvailable: false,
      },
    });

    const inserted = insertMock.mock.calls[0][0] as Record<string, unknown>;
    expect(inserted.memory_percent).toBeNull();
  });

  it("uses embedded official upload defaults when Supabase env vars are missing", async () => {
    delete process.env.METRILLM_SUPABASE_URL;
    delete process.env.METRILLM_SUPABASE_ANON_KEY;
    singleMock.mockResolvedValueOnce({ data: { id: "row-defaults" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    const out = await uploadBenchResult(sampleResult());

    expect(createClientMock).toHaveBeenCalledWith(
      "https://phvvzbgasxobjzjnkewf.supabase.co",
      expect.stringContaining("eyJhbGciOiJIUzI1Ni")
    );
    expect(out.url).toBe("https://metrillm.dev/result/row-defaults");
  });

  it("treats placeholder Supabase env vars as unconfigured and falls back to embedded defaults", async () => {
    process.env.METRILLM_SUPABASE_URL = "https://your-project.supabase.co";
    process.env.METRILLM_SUPABASE_ANON_KEY = "your-supabase-anon-key";
    singleMock.mockResolvedValueOnce({ data: { id: "row-placeholder-fallback" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    const out = await uploadBenchResult(sampleResult());

    expect(createClientMock).toHaveBeenCalledWith(
      "https://phvvzbgasxobjzjnkewf.supabase.co",
      expect.stringContaining("eyJhbGciOiJIUzI1Ni")
    );
    expect(out.url).toBe("https://metrillm.dev/result/row-placeholder-fallback");
  });

  it("persists explicit non-thinking mode as false", async () => {
    singleMock.mockResolvedValueOnce({ data: { id: "row-false" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    await uploadBenchResult({
      ...sampleResult(),
      modelInfo: {
        ...sampleResult().modelInfo,
        thinkingDetected: false,
      },
    });

    const inserted = insertMock.mock.calls[0][0] as Record<string, unknown>;
    expect(inserted.thinking_detected).toBe(false);
  });

  it("uses configured public base URL and trims trailing slash", async () => {
    process.env.METRILLM_PUBLIC_RESULT_BASE_URL = "https://example.test/";
    singleMock.mockResolvedValueOnce({ data: { id: "row-2" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    const out = await uploadBenchResult(sampleResult());
    expect(out.url).toBe("https://example.test/result/row-2");
  });

  it("falls back to metrillm.dev when public URL env is a placeholder", async () => {
    process.env.METRILLM_PUBLIC_RESULT_BASE_URL = "https://your-dashboard-domain";
    singleMock.mockResolvedValueOnce({ data: { id: "row-placeholder" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    const out = await uploadBenchResult(sampleResult());
    expect(out.url).toBe("https://metrillm.dev/result/row-placeholder");
  });

  it("keeps configured public URL in production", async () => {
    process.env.NODE_ENV = "production";
    process.env.METRILLM_PUBLIC_RESULT_BASE_URL = "https://example.test/";
    singleMock.mockResolvedValueOnce({ data: { id: "row-prod" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    const out = await uploadBenchResult(sampleResult());
    expect(out.url).toBe("https://example.test/result/row-prod");
  });

  it("falls back to metrillm.dev in production when public URL env is a placeholder", async () => {
    process.env.NODE_ENV = "production";
    process.env.METRILLM_PUBLIC_RESULT_BASE_URL = "https://YOUR_DASHBOARD_DOMAIN";
    singleMock.mockResolvedValueOnce({ data: { id: "row-prod-placeholder" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    const out = await uploadBenchResult(sampleResult());
    expect(out.url).toBe("https://metrillm.dev/result/row-prod-placeholder");
  });

  it("keeps the result URL and reports contact failure when the RPC is unavailable", async () => {
    singleMock.mockResolvedValueOnce({ data: { id: "row-lead" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    const out = await uploadBenchResult(
      {
        ...sampleResult(),
        submitter: {
          nickname: "cyril",
          emailHash: "hash-123",
        },
      },
      { submitterEmail: "hello@example.com" }
    );

    expect(out.id).toBe("row-lead");
    expect(out.contactFailed).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("upsert_benchmark_lead", {
      p_email: "hello@example.com", p_email_hash: "hash-123", p_nickname: "cyril",
    });
  });

  it("recognizes the March score migration without permitting other edits", async () => {
    const original = sampleResult();
    original.fitness.qualityScore = { total: 50, reasoning: 10, math: 10, coding: 10, instructionFollowing: 10, structuredOutput: 5, multilingual: 5 };
    original.fitness.globalScore = 58;
    original.fitness.verdict = "MARGINAL";
    const stored = structuredClone(original);
    stored.fitness.globalScore = 56;
    const { uploadBenchResult } = await import("../src/core/uploader.js");
    for (const result of [stored, { ...stored, model: "different" }]) {
      singleMock.mockResolvedValueOnce({ data: null, error: { code: "23505" } });
      lookupMock.mockResolvedValueOnce({ data: { id: "original", result } });
    }
    await expect(uploadBenchResult(original)).resolves.toMatchObject({ alreadyShared: true });
    await expect(uploadBenchResult(original)).rejects.toThrow("different result");
  });

  it("recovers a lost response without reassigning the original run", async () => {
    singleMock.mockResolvedValueOnce({ data: null, error: { code: "23505" } });
    lookupMock.mockResolvedValueOnce({ data: { id: "original", result: sampleResult() } });
    const { uploadBenchResult } = await import("../src/core/uploader.js");
    const retry = { ...sampleResult(), submitter: { nickname: "new", emailHash: "changed" } };
    const out = await uploadBenchResult(retry, { submitterEmail: "new@example.com" });
    expect(out.url).toBe("https://metrillm.dev/result/original");
    expect(out.alreadyShared).toBe(true);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("refuses a conflicting payload that reuses a stored run hash", async () => {
    singleMock.mockResolvedValueOnce({ data: null, error: { code: "23505" } });
    lookupMock.mockResolvedValueOnce({ data: { id: "different", result: { ...sampleResult(), model: "different" } } });
    const { uploadBenchResult } = await import("../src/core/uploader.js");
    await expect(uploadBenchResult(sampleResult())).rejects.toThrow("different result");
  });

  it("requires explicit consent before uploading llama.cpp results", async () => {
    const { uploadBenchResult } = await import("../src/core/uploader.js");
    const result = sampleResult();
    result.metadata.runtimeBackend = "llama-cpp";
    await expect(uploadBenchResult(result)).rejects.toThrow("confirmPublic");
    await expect(uploadBenchResult(result, { confirmPublic: true })).rejects.toThrow("full benchmark");
    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("protects the local model path even if sharing was confirmed", async () => {
    const { uploadBenchResult } = await import("../src/core/uploader.js");
    const result = sampleResult();
    result.metadata.runtimeBackend = "llama-cpp";
    for (const model of ["/home/user/model.gguf", "C:\\Users\\user\\model.gguf"]) {
      await expect(uploadBenchResult({ ...result, model }, { confirmPublic: true })).rejects.toThrow("--alias");
    }
    expect(createClientMock).not.toHaveBeenCalled();
  });

  it.each(["mlx-lm", "vllm"])("rejects manual uploads from %s before opening a client", async backend => {
    const { uploadBenchResult } = await import("../src/core/uploader.js");
    const result = sampleResult();
    result.metadata.runtimeBackend = backend;
    await expect(uploadBenchResult(result, { confirmPublic: true })).rejects.toThrow("local only");
    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("publishes llama.cpp as unranked and returns the original URL on retry", async () => {
    const { uploadBenchResult } = await import("../src/core/uploader.js");
    const result = sampleResult();
    result.metadata.runtimeBackend = "llama-cpp";
    const category = { score: 100, correct: 1, total: 1, details: [] };
    result.quality = { reasoning: category, math: category, coding: category,
      instructionFollowing: category, structuredOutput: category, multilingual: category };
    result.fitness.globalScore = 74;
    singleMock.mockResolvedValueOnce({ data: { id: "llama-run" }, error: null });
    singleMock.mockResolvedValueOnce({ data: null, error: { code: "23505" } });
    lookupMock.mockResolvedValueOnce({ data: { id: "llama-run", result: { ...result, metadata: { ...result.metadata } } }, error: null });

    result.metadata.runtimeBackend = "llamacpp";
    const uploaded = await uploadBenchResult(result, { confirmPublic: true });
    const retry = await uploadBenchResult(result, { confirmPublic: true });

    expect(fromMock).toHaveBeenCalledWith("benchmarks");
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({
      runtime_backend: "llama-cpp",
      global_score: null,
      result: expect.objectContaining({ fitness: expect.objectContaining({ globalScore: 74 }) }),
    }));
    expect(uploaded).toEqual({
      id: "llama-run",
      url: "https://metrillm.dev/result/llama-run",
      rankGlobalPct: null,
      rankCpuPct: null,
      totalCount: 0,
    });
    expect(retry).toEqual({ ...uploaded, alreadyShared: true });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("returns the public URL without a rank request when the caller skips ranks", async () => {
    singleMock.mockResolvedValueOnce({ data: { id: "local-share" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");
    const result = sampleResult();
    result.fitness.globalScore = 80;
    const out = await uploadBenchResult(result, { skipRank: true });
    expect(out.url).toBe("https://metrillm.dev/result/local-share");
    expect(out.rankGlobalPct).toBeNull();
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("computes percentile ranks when score and counts are available", async () => {
    rpcMock.mockResolvedValueOnce({
      data: { total_count: 100, better_count: 19, cpu_total: 20, cpu_better: 3 },
      error: null,
    });
    singleMock.mockResolvedValueOnce({ data: { id: "row-rank" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    const out = await uploadBenchResult({
      ...sampleResult(),
      fitness: {
        ...sampleResult().fitness,
        globalScore: 80,
      },
    });

    expect(rpcMock).toHaveBeenCalledWith("get_rank", {
      p_global_score: 80,
      p_cpu: "CPU",
    });
    expect(out).toEqual({
      id: "row-rank",
      url: "https://metrillm.dev/result/row-rank",
      rankGlobalPct: 20,
      rankCpuPct: 20,
      totalCount: 100,
    });
  });

  it("surfaces duplicate upload as friendly message", async () => {
    singleMock.mockResolvedValueOnce({
      data: null,
      error: { code: "23505", message: "duplicate key" },
    });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    await expect(uploadBenchResult(sampleResult())).rejects.toThrow(
      "This benchmark result has already been uploaded."
    );
  });

  it("includes runtime_backend and model_format in uploaded row", async () => {
    singleMock.mockResolvedValueOnce({ data: { id: "row-rt" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    const result = sampleResult();
    result.metadata.runtimeBackend = "ollama";
    result.metadata.modelFormat = "gguf";
    await uploadBenchResult(result);

    const inserted = insertMock.mock.calls[0][0] as Record<string, unknown>;
    expect(inserted.runtime_backend).toBe("ollama");
    expect(inserted.model_format).toBe("gguf");
  });

  it("defaults runtime_backend and model_format when metadata fields are absent", async () => {
    singleMock.mockResolvedValueOnce({ data: { id: "row-def" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    const result = sampleResult();
    delete result.metadata.runtimeBackend;
    delete result.metadata.modelFormat;
    await uploadBenchResult(result);

    const inserted = insertMock.mock.calls[0][0] as Record<string, unknown>;
    expect(inserted.runtime_backend).toBe("ollama");
    expect(inserted.model_format).toBe("gguf");
  });

  it("uploads unknown model_format instead of inventing gguf for LM Studio", async () => {
    singleMock.mockResolvedValueOnce({ data: { id: "row-lm-unknown" }, error: null });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    const result = sampleResult();
    result.metadata.runtimeBackend = "lm-studio";
    delete result.metadata.modelFormat;
    await uploadBenchResult(result);

    const inserted = insertMock.mock.calls[0][0] as Record<string, unknown>;
    expect(inserted.runtime_backend).toBe("lm-studio");
    expect(inserted.model_format).toBe("unknown");
  });

  it("surfaces generic upload errors", async () => {
    singleMock.mockResolvedValueOnce({
      data: null,
      error: { code: "other", message: "network down" },
    });
    const { uploadBenchResult } = await import("../src/core/uploader.js");

    await expect(uploadBenchResult(sampleResult())).rejects.toThrow(
      "Upload failed: network down"
    );
  });
});
