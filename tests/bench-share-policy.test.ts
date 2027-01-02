/**
 * Test intent:
 * - Enforce sharing policy: uploads are allowed only for full benchmarks.
 *
 * Why it matters:
 * - Perf-only runs skip quality scoring and must not be published.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  listModelsMock,
  resolveRuntimeModelMock,
  getRuntimeVersionMock,
  getRuntimeNameMock,
  setRuntimeKeepAliveMock,
  setRuntimeByNameMock,
  unloadModelMock,
  getHardwareInfoMock,
  runPerformanceBenchMock,
  runReasoningBenchMock,
  runMathBenchMock,
  runCodingBenchMock,
  runInstructionFollowingBenchMock,
  runStructuredOutputBenchMock,
  runMultilingualBenchMock,
  computeFitnessMock,
  saveResultMock,
  uploadBenchResultMock,
  promptShareMock,
  openUrlMock,
  warnMsgMock,
  successMsgMock,
  spinnerSucceedMock,
} = vi.hoisted(() => ({
  listModelsMock: vi.fn(),
  resolveRuntimeModelMock: vi.fn(),
  getRuntimeVersionMock: vi.fn(),
  getRuntimeNameMock: vi.fn(() => "ollama"),
  setRuntimeKeepAliveMock: vi.fn(),
  setRuntimeByNameMock: vi.fn(),
  unloadModelMock: vi.fn(),
  getHardwareInfoMock: vi.fn(),
  runPerformanceBenchMock: vi.fn(),
  runReasoningBenchMock: vi.fn(),
  runMathBenchMock: vi.fn(),
  runCodingBenchMock: vi.fn(),
  runInstructionFollowingBenchMock: vi.fn(),
  runStructuredOutputBenchMock: vi.fn(),
  runMultilingualBenchMock: vi.fn(),
  computeFitnessMock: vi.fn(),
  saveResultMock: vi.fn(),
  uploadBenchResultMock: vi.fn(),
  promptShareMock: vi.fn(),
  openUrlMock: vi.fn(),
  warnMsgMock: vi.fn(),
  successMsgMock: vi.fn(),
  spinnerSucceedMock: vi.fn(),
}));

vi.mock("../src/core/runtime.js", () => ({
  listModels: listModelsMock,
  resolveRuntimeModel: resolveRuntimeModelMock,
  getRuntimeVersion: getRuntimeVersionMock,
  setRuntimeByName: setRuntimeByNameMock,
  getRuntimeName: getRuntimeNameMock,
  getRuntimeDisplayName: () => "Ollama",
  getRuntimeModelInstallHint: () => "Pull one with: ollama pull <model>",
  getRuntimeSetupHints: () => [
    "Start it with:  ollama serve",
    "Install it at:  https://ollama.com",
  ],
  getRuntimeModelFormat: () => "gguf",
  setRuntimeKeepAlive: setRuntimeKeepAliveMock,
  unloadModel: unloadModelMock,
}));

vi.mock("../src/core/hardware.js", () => ({
  getHardwareInfo: getHardwareInfoMock,
}));

vi.mock("../src/benchmarks/performance.js", () => ({
  runPerformanceBench: runPerformanceBenchMock,
}));

vi.mock("../src/benchmarks/reasoning.js", () => ({
  runReasoningBench: runReasoningBenchMock,
}));

vi.mock("../src/benchmarks/math.js", () => ({
  runMathBench: runMathBenchMock,
}));

vi.mock("../src/benchmarks/coding.js", () => ({
  runCodingBench: runCodingBenchMock,
}));

vi.mock("../src/benchmarks/instruction-following.js", () => ({
  runInstructionFollowingBench: runInstructionFollowingBenchMock,
}));

vi.mock("../src/benchmarks/structured-output.js", () => ({
  runStructuredOutputBench: runStructuredOutputBenchMock,
}));

vi.mock("../src/benchmarks/multilingual.js", () => ({
  runMultilingualBench: runMultilingualBenchMock,
}));

vi.mock("../src/scoring/fitness.js", () => ({
  computeFitness: computeFitnessMock,
}));

vi.mock("../src/ui/results-table.js", () => ({
  printHardwareTable: vi.fn(),
  printPerformanceTable: vi.fn(),
  printQualityTable: vi.fn(),
  printSummaryTable: vi.fn(),
}));

vi.mock("../src/ui/verdict.js", () => ({
  printVerdict: vi.fn(),
}));

vi.mock("../src/ui/progress.js", () => ({
  stepHeader: vi.fn(),
  errorMsg: vi.fn(),
  warnMsg: warnMsgMock,
  infoMsg: vi.fn(),
  createSpinner: () => ({
    start: vi.fn(),
    succeed: spinnerSucceedMock,
    fail: vi.fn(),
    isSpinning: false,
    text: "",
  }),
  successMsg: successMsgMock,
}));

vi.mock("../src/core/store.js", () => ({
  saveResult: saveResultMock,
}));

vi.mock("../src/core/uploader.js", async (original) => ({
  ...await original<typeof import("../src/core/uploader.js")>(),
  uploadBenchResult: uploadBenchResultMock,
}));

vi.mock("../src/ui/share-prompt.js", () => ({
  promptShare: promptShareMock,
}));

vi.mock("../src/ui/thinking-prompt.js", () => ({
  promptThinkingMode: vi.fn(async () => false),
}));

vi.mock("../src/utils.js", () => ({
  openUrl: openUrlMock,
}));

vi.mock("../src/core/telemetry.js", () => ({
  trackBenchStarted: vi.fn(async () => {}),
  trackBenchCompleted: vi.fn(async () => {}),
  trackBenchShared: vi.fn(async () => {}),
  flushTelemetry: vi.fn(async () => {}),
}));

import { benchCommand } from "../src/commands/bench.js";

describe("bench share policy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getRuntimeNameMock.mockReturnValue("ollama");
    setRuntimeByNameMock.mockReturnValue("ollama");
    listModelsMock.mockResolvedValue([{ name: "test-model", size: 123, modelFormat: "gguf" }]);
    resolveRuntimeModelMock.mockResolvedValue({ name: "test-model", size: 123, modelFormat: "gguf" });
    getRuntimeVersionMock.mockResolvedValue("0.5.12");
    getHardwareInfoMock.mockResolvedValue({
      cpu: "CPU",
      cpuCores: 8,
      cpuPCores: null,
      cpuECores: null,
      cpuFreqGHz: null,
      totalMemoryGB: 32,
      freeMemoryGB: 12,
      memoryType: null,
      swapTotalGB: 0,
      swapUsedGB: 0,
      gpu: "GPU",
      gpuCores: null,
      gpuVramMB: null,
      os: "OS",
      arch: "arm64",
    });
    runPerformanceBenchMock.mockResolvedValue({
      metrics: {
        tokensPerSecond: 40,
        ttft: 900,
        loadTime: 1500,
        totalTokens: 500,
        promptTokens: 100,
        completionTokens: 400,
        memoryUsedGB: 10,
        memoryPercent: 31,
        memoryHostPercent: 60,
      },
      thinkingDetected: false,
    });
    const category = { score: 80, correct: 8, total: 10, details: [] };
    runReasoningBenchMock.mockResolvedValue(category);
    runMathBenchMock.mockResolvedValue(category);
    runCodingBenchMock.mockResolvedValue(category);
    runInstructionFollowingBenchMock.mockResolvedValue(category);
    runStructuredOutputBenchMock.mockResolvedValue(category);
    runMultilingualBenchMock.mockResolvedValue(category);
    computeFitnessMock.mockImplementation((_perf: unknown, quality: unknown) => ({
      verdict: "GOOD",
      globalScore: quality ? 75 : null,
      hardwareFitScore: 70,
      performanceScore: { total: 70, speed: 28, ttft: 22, memory: 20 },
      qualityScore: quality
        ? {
            total: 78,
            reasoning: 16,
            coding: 16,
            instructionFollowing: 16,
            structuredOutput: 12,
            math: 10,
            multilingual: 8,
          }
        : null,
      categoryLabels: quality ? [] : null,
      disqualifiers: [],
      warnings: [],
      interpretation: "ok",
      tuning: {
        profile: "BALANCED",
        speed: { excellent: 30, good: 16, marginal: 7, hardMin: 5 },
        ttft: { excellentMs: 1000, goodMs: 2200, marginalMs: 5000, hardMaxMs: 15000 },
        loadTimeHardMaxMs: 180000,
      },
    }));
    saveResultMock.mockResolvedValue("/tmp/result.json");
    uploadBenchResultMock.mockResolvedValue({
      id: "id-1",
      url: "https://example.test/result/id-1",
      rankGlobalPct: null,
      rankCpuPct: null,
      totalCount: 0,
    });
    promptShareMock.mockResolvedValue("share");
  });

  it.each(["mlx-lm", "vllm"])("persists %s under its own name with no upload or telemetry", async backend => {
    const telemetry = await import("../src/core/telemetry.js");
    getRuntimeNameMock.mockReturnValue(backend);
    await benchCommand({ model: "test-model", setExitCode: false });
    expect(saveResultMock.mock.calls[0][0].metadata.runtimeBackend).toBe(backend);
    expect(promptShareMock).not.toHaveBeenCalled();
    expect(telemetry.trackBenchStarted).not.toHaveBeenCalled();
    expect(telemetry.trackBenchCompleted).not.toHaveBeenCalled();
    await benchCommand({ model: "test-model", share: true, setExitCode: false });
    expect(uploadBenchResultMock).not.toHaveBeenCalled();
  });

  it("distinguishes an inaccessible local catalog from a stale model", async () => {
    getRuntimeNameMock.mockReturnValue("vllm");
    listModelsMock.mockRejectedValueOnce(new Error("request failed (401)"));
    const outcome = await benchCommand({ model: "test-model", json: true, setExitCode: false });
    expect(outcome.error).toContain("401");
    expect(runPerformanceBenchMock).not.toHaveBeenCalled();
  });

  it("keeps telemetry disabled for the whole run even when publishing", async () => {
    const telemetry = await import("../src/core/telemetry.js");
    await benchCommand({ model: "test-model", telemetry: false, share: true, setExitCode: false });
    expect(uploadBenchResultMock).toHaveBeenCalledOnce();
    expect(telemetry.trackBenchStarted).not.toHaveBeenCalled();
    expect(telemetry.trackBenchCompleted).not.toHaveBeenCalled();
    expect(telemetry.trackBenchShared).not.toHaveBeenCalled();
  });

  it("publishes without opening a browser in scripts", async () => {
    const tty = process.stdout.isTTY;
    process.stdout.isTTY = false;
    try {
      await benchCommand({ model: "test-model", setExitCode: false });
    } finally {
      process.stdout.isTTY = tty;
    }
    expect(uploadBenchResultMock).toHaveBeenCalledOnce();
    expect(openUrlMock).not.toHaveBeenCalled();
  });

  it.each([{ share: false }, { ciNoMenu: true }, { json: true }])(
    "suppresses automatic publication for %j",
    async options => {
      await benchCommand({ model: "test-model", setExitCode: false, ...options });
      expect(saveResultMock).toHaveBeenCalled();
      expect(uploadBenchResultMock).not.toHaveBeenCalled();
    },
  );

  it("keeps llama.cpp runs local unless --share is passed", async () => {
    getRuntimeNameMock.mockReturnValue("llama-cpp");
    await benchCommand({ model: "test-model", setExitCode: false });
    expect(saveResultMock).toHaveBeenCalled();
    expect(promptShareMock).not.toHaveBeenCalled();
    expect(uploadBenchResultMock).not.toHaveBeenCalled();
  });

  it("shows a public URL for --share without ranks or llama.cpp telemetry", async () => {
    const telemetry = await import("../src/core/telemetry.js");
    getRuntimeNameMock.mockReturnValue("llama-cpp");
    await benchCommand({ model: "test-model", share: true, setExitCode: false });
    expect(uploadBenchResultMock).toHaveBeenCalledWith(saveResultMock.mock.calls[0][0], { confirmPublic: true, skipRank: true });
    expect(spinnerSucceedMock).toHaveBeenCalledWith("Shared! https://example.test/result/id-1");
    expect(successMsgMock).not.toHaveBeenCalledWith(expect.stringMatching(/% globally|% on /));
    expect(telemetry.trackBenchStarted).not.toHaveBeenCalled();
    expect(telemetry.trackBenchCompleted).not.toHaveBeenCalled();
    expect(telemetry.trackBenchShared).not.toHaveBeenCalled();
  });

  it("rejects a stale llama.cpp alias before scoring the loaded model", async () => {
    getRuntimeNameMock.mockReturnValue("llama-cpp");
    const run = await benchCommand({ model: "stale", setExitCode: false });
    expect(run.failedModels).toEqual(["stale"]);
    expect(saveResultMock).not.toHaveBeenCalled();
  });

  it("never uploads when perf-only is enabled", async () => {
    await benchCommand({
      model: "test-model",
      perfOnly: true,
      share: true,
      setExitCode: false,
      ciNoMenu: false,
    });

    expect(promptShareMock).not.toHaveBeenCalled();
    expect(uploadBenchResultMock).not.toHaveBeenCalled();
    expect(openUrlMock).not.toHaveBeenCalled();
    expect(setRuntimeByNameMock).not.toHaveBeenCalled();
    expect(warnMsgMock).toHaveBeenCalledWith(
      "Sharing is not available in performance-only mode. Run a full benchmark to upload results."
    );
  });

  it("returns the results after 2 s when the telemetry flush hangs", async () => {
    const telemetry = await import("../src/core/telemetry.js");
    vi.mocked(telemetry.flushTelemetry).mockReturnValueOnce(new Promise(() => {}));
    vi.useFakeTimers();
    try {
      const outcome = benchCommand({ model: "test-model", perfOnly: true, setExitCode: false });
      await vi.advanceTimersByTimeAsync(2_000);
      expect((await outcome).results).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not idle once the telemetry flush is done", async () => {
    vi.useFakeTimers();
    try {
      await benchCommand({ model: "test-model", perfOnly: true, setExitCode: false });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("forwards timeout overrides to performance and quality benchmarks", async () => {
    await benchCommand({
      model: "test-model",
      perfOnly: false,
      share: false,
      setExitCode: false,
      ciNoMenu: true,
      perfWarmupTimeoutMs: 500_000,
      perfPromptTimeoutMs: 180_000,
      qualityTimeoutMs: 240_000,
      codingTimeoutMs: 360_000,
      streamStallTimeoutMs: 210_000,
    });

    expect(runPerformanceBenchMock).toHaveBeenCalledWith(
      "test-model",
      expect.objectContaining({
        warmupTimeoutMs: 500_000,
        promptTimeoutMs: 180_000,
        think: false,
        streamStallTimeoutMs: 210_000,
      })
    );
    expect(runReasoningBenchMock).toHaveBeenCalledWith(
      "test-model",
      expect.objectContaining({ timeoutMs: 240_000, think: false })
    );
    expect(runMathBenchMock).toHaveBeenCalledWith(
      "test-model",
      expect.objectContaining({ timeoutMs: 240_000, think: false })
    );
    expect(runCodingBenchMock).toHaveBeenCalledWith(
      "test-model",
      expect.objectContaining({ timeoutMs: 360_000, think: false })
    );
    expect(runInstructionFollowingBenchMock).toHaveBeenCalledWith(
      "test-model",
      expect.objectContaining({ timeoutMs: 240_000, think: false })
    );
    expect(runStructuredOutputBenchMock).toHaveBeenCalledWith(
      "test-model",
      expect.objectContaining({ timeoutMs: 240_000, think: false })
    );
    expect(runMultilingualBenchMock).toHaveBeenCalledWith(
      "test-model",
      expect.objectContaining({ timeoutMs: 240_000, think: false })
    );
  });

  it("persists observed thinking detection when explicitly enabled", async () => {
    await benchCommand({
      model: "test-model",
      perfOnly: false,
      share: false,
      setExitCode: false,
      ciNoMenu: true,
      thinking: true,
    });

    expect(runPerformanceBenchMock).toHaveBeenCalledWith(
      "test-model",
      expect.objectContaining({ think: true })
    );
    expect(runReasoningBenchMock).toHaveBeenCalledWith(
      "test-model",
      expect.objectContaining({ think: true })
    );
    const savedResult = saveResultMock.mock.calls[0]?.[0];
    expect(savedResult?.modelInfo?.thinkingDetected).toBe(false);
    expect(savedResult?.metadata?.benchmarkProfile?.thinkingMode).toBe("enabled");
  });

  it("persists observed thinking detection even when benchmark mode is disabled", async () => {
    runPerformanceBenchMock.mockResolvedValueOnce({
      metrics: {
        tokensPerSecond: 40,
        ttft: 900,
        loadTime: 1500,
        totalTokens: 500,
        promptTokens: 100,
        completionTokens: 400,
        memoryUsedGB: 10,
        memoryPercent: 31,
        memoryHostPercent: 60,
      },
      thinkingDetected: true,
    });

    await benchCommand({
      model: "test-model",
      perfOnly: false,
      share: false,
      setExitCode: false,
      ciNoMenu: true,
      thinking: false,
    });

    const savedResult = saveResultMock.mock.calls[0]?.[0];
    expect(savedResult?.modelInfo?.thinkingDetected).toBe(true);
    expect(savedResult?.metadata?.benchmarkProfile?.thinkingMode).toBe("disabled");
  });

  it("uses per-model modelFormat metadata when available", async () => {
    listModelsMock.mockResolvedValueOnce([{ name: "test-model", size: 123, modelFormat: "mlx" }]);

    await benchCommand({
      model: "test-model",
      perfOnly: false,
      share: false,
      setExitCode: false,
      ciNoMenu: true,
    });

    expect(saveResultMock).toHaveBeenCalledTimes(1);
    const savedResult = saveResultMock.mock.calls[0]?.[0];
    expect(savedResult?.metadata?.modelFormat).toBe("mlx");
  });

  it("resolves exact LM Studio model format when initial discovery lacks it", async () => {
    getRuntimeNameMock.mockReturnValue("lm-studio");
    listModelsMock.mockResolvedValueOnce([{ name: "test-model", size: 123 }]);
    resolveRuntimeModelMock.mockResolvedValueOnce({
      name: "test-model",
      size: 123,
      parameterSize: "12B",
      quantization: "4bit",
      family: "custom",
      modelFormat: "gglm",
    });

    await benchCommand({
      model: "test-model",
      perfOnly: false,
      share: false,
      setExitCode: false,
      ciNoMenu: true,
    });

    const savedResult = saveResultMock.mock.calls[0]?.[0];
    expect(savedResult?.metadata?.modelFormat).toBe("gglm");
    expect(savedResult?.modelInfo).toMatchObject({
      parameterSize: "12B",
      quantization: "4bit",
      family: "custom",
    });
  });
});
