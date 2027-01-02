import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  loadConfigMock,
  saveConfigMock,
  posthogCtorMock,
  captureMock,
  shutdownMock,
} = vi.hoisted(() => ({
  loadConfigMock: vi.fn(),
  saveConfigMock: vi.fn(),
  posthogCtorMock: vi.fn(),
  captureMock: vi.fn(),
  shutdownMock: vi.fn(),
}));

vi.mock("../src/core/store.js", () => ({
  loadConfig: loadConfigMock,
  saveConfig: saveConfigMock,
}));

vi.mock("posthog-node", () => ({
  PostHog: posthogCtorMock,
}));

describe("telemetry", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    loadConfigMock.mockReset();
    process.env.METRILLM_POSTHOG_KEY = "phc_test_key";
    posthogCtorMock.mockImplementation(function MockPostHog(this: Record<string, unknown>) {
      this.capture = captureMock;
      this.shutdown = shutdownMock;
    });
  });

  it("does not capture events when telemetry is disabled", async () => {
    loadConfigMock.mockResolvedValueOnce({ telemetry: false });
    const telemetry = await import("../src/core/telemetry.js");

    await telemetry.trackEvent("bench_started", { model: "qwen" });
    expect(captureMock).not.toHaveBeenCalled();
  });

  it("captures events when telemetry is enabled", async () => {
    loadConfigMock.mockResolvedValueOnce({ telemetry: true });
    const telemetry = await import("../src/core/telemetry.js");

    await telemetry.trackBenchStarted({
      model: "qwen2.5:7b",
      os: "macOS",
      arch: "arm64",
      cpuCores: 8,
      ramGb: 32,
    });

    expect(posthogCtorMock).toHaveBeenCalledTimes(1);
    expect(captureMock).toHaveBeenCalledTimes(1);
    const payload = captureMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.event).toBe("bench_started");
    expect((payload.properties as Record<string, unknown>).source).toBe("metrillm-cli");
  });

  it("honors an opt-out saved by another process", async () => {
    loadConfigMock.mockResolvedValueOnce({});
    const telemetry = await import("../src/core/telemetry.js");

    await telemetry.saveTelemetryConsent(true);
    expect(saveConfigMock).toHaveBeenCalledWith({ telemetry: true });

    loadConfigMock.mockResolvedValueOnce({ telemetry: true }).mockResolvedValueOnce({ telemetry: false });
    await telemetry.trackBenchShared({ model: "qwen", verdict: "GOOD" });
    await telemetry.trackBenchShared({ model: "qwen", verdict: "GOOD" });
    expect(captureMock).toHaveBeenCalledTimes(1);
  });

  it("flushTelemetry is safe with no client and with shutdown errors", async () => {
    loadConfigMock.mockResolvedValue({ telemetry: true });
    const telemetry = await import("../src/core/telemetry.js");

    await telemetry.flushTelemetry();
    expect(shutdownMock).not.toHaveBeenCalled();

    await telemetry.trackBenchExported({ format: "json" });
    shutdownMock.mockRejectedValueOnce(new Error("flush failed"));
    await telemetry.flushTelemetry();
    expect(shutdownMock).toHaveBeenCalledTimes(1);
  });

  it("sends usage stats by default when a key is configured", async () => {
    loadConfigMock.mockResolvedValueOnce({});
    const telemetry = await import("../src/core/telemetry.js");
    await telemetry.trackEvent("bench_started");
    expect(captureMock).toHaveBeenCalledOnce();
  });

  it("does not capture events without a key", async () => {
    delete process.env.METRILLM_POSTHOG_KEY;
    const telemetry = await import("../src/core/telemetry.js");
    await telemetry.trackEvent("bench_started");
    expect(captureMock).not.toHaveBeenCalled();
  });
});
