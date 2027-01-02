/**
 * Test intent:
 * - Validate local persistence (results + config) in an isolated home directory.
 *
 * Why it matters:
 * - Local history and share preferences are core UX features.
 * - Broken persistence causes confusing behavior across runs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stat, chmod, symlink, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { BenchResult } from "../src/types.js";

let fakeHome = "";
let prevHome: string | undefined;
let prevUserProfile: string | undefined;

function sampleResult(model = "qwen2.5:7b"): BenchResult {
  return {
    model,
    hardware: {
      cpu: "CPU",
      cpuCores: 8,
      cpuPCores: null,
      cpuECores: null,
      cpuFreqGHz: null,
      totalMemoryGB: 32,
      freeMemoryGB: 16,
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
      tokensPerSecond: 40,
      ttft: 800,
      loadTime: 2000,
      totalTokens: 500,
      promptTokens: 100,
      completionTokens: 400,
      memoryUsedGB: 10,
      memoryPercent: 31,
    },
    quality: null,
    fitness: {
      verdict: "GOOD",
      globalScore: null,
      hardwareFitScore: 72,
      performanceScore: { total: 72, speed: 30, ttft: 24, memory: 18 },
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

describe("store", () => {
  beforeEach(async () => {
    prevHome = process.env.HOME;
    prevUserProfile = process.env.USERPROFILE;
    fakeHome = await mkdtemp(join(tmpdir(), "metrillm-store-home-"));
    process.env.HOME = fakeHome;
    process.env.USERPROFILE = fakeHome;
    vi.resetModules();
  });

  afterEach(async () => {
    if (prevHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = prevHome;
    }
    if (prevUserProfile === undefined) {
      delete process.env.USERPROFILE;
    } else {
      process.env.USERPROFILE = prevUserProfile;
    }
    if (fakeHome) {
      await rm(fakeHome, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")("restricts pre-existing profiles when saving contact details", async () => {
    const store = await import("../src/core/store.js");
    const path = join(fakeHome, ".metrillm", "config.json");
    await store.saveConfig({ autoShare: "ask" });
    await chmod(path, 0o644);
    await store.saveConfig({ autoShare: "ask", submitterEmail: "test@example.com" });
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect((await store.loadConfig()).submitterEmail).toBe("test@example.com");
  });

  it("does not follow a result link when asked to share a saved file", async () => {
    const store = await import("../src/core/store.js");
    const result = sampleResult("link-test");
    result.metadata.runtimeBackend = "llama-cpp";
    const target = await store.saveResult(result);
    const link = join(store.getResultsDir(), "alias.json");
    await symlink(target, link, "file");
    const { handleShareResult } = await import("../mcp/src/tools.js");
    await expect(handleShareResult({ resultFile: link })).rejects.toThrow("regular file");
  });

  it("shares a saved llama.cpp result through MCP only with explicit consent", async () => {
    const store = await import("../src/core/store.js");
    const result = sampleResult();
    result.metadata.runtimeBackend = "llama-cpp";
    const category = { score: 100, correct: 1, total: 1, details: [] };
    result.quality = { reasoning: category, math: category, coding: category,
      instructionFollowing: category, structuredOutput: category, multilingual: category };
    result.fitness.globalScore = 74;
    const resultFile = await store.saveResult(result);
    const { handleShareResult, shareResultSchema } = await import("../mcp/src/tools.js");
    const fetchMock = vi.fn(async () => Response.json({ id: "llama-run" }, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(handleShareResult(shareResultSchema.parse({ resultFile }))).rejects.toThrow("confirmPublic");
      expect(fetchMock).not.toHaveBeenCalled();

      const output = await handleShareResult(shareResultSchema.parse({ resultFile, confirmPublic: true }));
      expect(JSON.parse(output)).toMatchObject({
        id: "llama-run",
        url: expect.stringMatching(/\/result\/llama-run$/),
        rankGlobalPct: null,
        rankCpuPct: null,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("preserves long MLX catalog paths in results without exceeding filename limits", async () => {
    const store = await import("../src/core/store.js");
    const first = sampleResult("/models/" + "cache/".repeat(45) + "model");
    first.metadata.runtimeBackend = "mlx-lm";
    const second = sampleResult("llama3.1:8b");

    const firstPath = await store.saveResult(first);
    const secondPath = await store.saveResult(second);

    expect(dirname(firstPath)).toBe(join(fakeHome, ".metrillm", "results"));
    expect(dirname(secondPath)).toBe(join(fakeHome, ".metrillm", "results"));

    const loaded = await store.loadResults();
    expect(loaded).toHaveLength(2);
    expect(loaded).toContainEqual(first);
    expect(loaded).toContainEqual(second);
  });

  it("shares by default without a terminal but skips after saving ask", async () => {
    const store = await import("../src/core/store.js");
    const { promptShare } = await import("../src/ui/share-prompt.js");
    const tty = process.stdout.isTTY;
    process.stdout.isTTY = false;
    try {
      expect(await promptShare(sampleResult())).toBe("share");
      await store.saveConfig({ autoShare: "ask", autoSharePreferenceSet: true });
      expect(await promptShare(sampleResult())).toBe("skip");
      expect((await store.loadConfig()).autoSharePreferenceSet).toBe(true);
    } finally {
      process.stdout.isTTY = tty;
    }
  });

  it("normalizes and keeps submitter profile when valid", async () => {
    const store = await import("../src/core/store.js");
    await store.saveConfig({
      autoShare: true,
      submitterNickname: "  Cyril   Bench  ",
      submitterEmail: "  CYRIL@Example.COM ",
    });

    const updated = await store.loadConfig();
    expect(updated.submitterNickname).toBe("Cyril Bench");
    expect(updated.submitterEmail).toBe("cyril@example.com");
  });

  it("drops invalid submitter profile fields from config", async () => {
    const store = await import("../src/core/store.js");
    const configPath = join(fakeHome, ".metrillm", "config.json");
    await mkdir(join(fakeHome, ".metrillm"), { recursive: true });
    await writeFile(configPath, JSON.stringify({
      autoShare: true,
      submitterNickname: "x",
      submitterEmail: "invalid-email",
    }), "utf8");

    const config = await store.loadConfig();
    expect(config.submitterNickname).toBeUndefined();
    expect(config.submitterEmail).toBeUndefined();
  });

  it("normalizes legacy autoShare=false to ask", async () => {
    const store = await import("../src/core/store.js");
    const configPath = join(fakeHome, ".metrillm", "config.json");
    await mkdir(join(fakeHome, ".metrillm"), { recursive: true });
    await writeFile(configPath, JSON.stringify({ autoShare: false }), "utf8");

    const config = await store.loadConfig();
    expect(config.autoShare).toBe("ask");
  });

  it("preserves legacy autoShare=ask preference", async () => {
    const store = await import("../src/core/store.js");
    const configPath = join(fakeHome, ".metrillm", "config.json");
    await mkdir(join(fakeHome, ".metrillm"), { recursive: true });
    await writeFile(configPath, JSON.stringify({ autoShare: "ask" }), "utf8");

    const config = await store.loadConfig();
    expect(config.autoShare).toBe("ask");
  });

  it.each([
    [{ telemetry: false }, true],
    [{ autoShare: true }, true],
    [{ autoShare: true, autoSharePreferenceSet: true }, true],
  ])("resolves saved sharing preferences independently of telemetry: %j", async (saved, expected) => {
    const store = await import("../src/core/store.js");
    await mkdir(join(fakeHome, ".metrillm"), { recursive: true });
    await writeFile(join(fakeHome, ".metrillm", "config.json"), JSON.stringify(saved), "utf8");

    expect((await store.loadConfig()).autoShare).toBe(expected);
  });

  it("preserves explicit ask preference after the new default is introduced", async () => {
    const store = await import("../src/core/store.js");
    const configPath = join(fakeHome, ".metrillm", "config.json");
    await mkdir(join(fakeHome, ".metrillm"), { recursive: true });
    await writeFile(configPath, JSON.stringify({
      autoShare: "ask",
      autoSharePreferenceSet: true,
    }), "utf8");

    const config = await store.loadConfig();
    expect(config.autoShare).toBe("ask");
    expect(config.autoSharePreferenceSet).toBe(true);
  });

  it("keeps both channels off when preferences cannot be decoded", async () => {
    const store = await import("../src/core/store.js");
    await mkdir(join(fakeHome, ".metrillm"), { recursive: true });
    await writeFile(join(fakeHome, ".metrillm", "config.json"), "{");
    expect(await store.loadConfig()).toMatchObject({ autoShare: "ask", telemetry: false });
  });

  it.each(["removed", "corrupt"])("refuses to replace a %s settings file during a prompt", async state => {
    const store = await import("../src/core/store.js");
    await store.saveConfig({ autoShare: "ask", telemetry: false });
    await store.loadConfig();
    const path = join(fakeHome, ".metrillm", "config.json");
    if (state === "removed") await rm(path);
    else await writeFile(path, "{");
    await expect(store.loadConfig("update")).rejects.toThrow();
    expect(await store.loadConfig()).toMatchObject({ autoShare: "ask", telemetry: false });
  });

  it("ignores malformed result files", async () => {
    const store = await import("../src/core/store.js");
    const path = await store.saveResult(sampleResult("mixtral:8x7b"));
    const dir = store.getResultsDir();
    await writeFile(join(dir, "bad.json"), "{ this-is: not-json", "utf8");
    const rawSaved = await readFile(path, "utf8");
    expect(rawSaved).toContain("mixtral:8x7b");

    const loaded = await store.loadResults();
    expect(loaded.some((r) => r.model === "mixtral:8x7b")).toBe(true);
  });

  it("uses unique filenames for same model and timestamp", async () => {
    const store = await import("../src/core/store.js");
    const first = sampleResult("qwen2.5:7b");
    const second = {
      ...sampleResult("qwen2.5:7b"),
      metadata: {
        ...sampleResult("qwen2.5:7b").metadata,
        rawLogHash: "def456",
      },
    };

    const firstPath = await store.saveResult(first);
    const secondPath = await store.saveResult(second);

    expect(firstPath).not.toBe(secondPath);

    const loaded = await store.loadResults();
    expect(loaded.filter((r) => r.model === "qwen2.5:7b")).toHaveLength(2);
  });
});
