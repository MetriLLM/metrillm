import { createHash } from "node:crypto";
import { arch, cpus, platform, totalmem } from "node:os";
import { PostHog } from "posthog-node";
import { loadConfig, saveConfig } from "./store.js";

const POSTHOG_API_KEY = process.env.METRILLM_POSTHOG_KEY ?? "";
const POSTHOG_HOST = "https://eu.i.posthog.com";

let client: PostHog | null = null;
let consent: boolean | undefined;
let distinctId: string | null = null;

function getDistinctId(): string {
  if (distinctId) return distinctId;
  const cpu = cpus()[0]?.model ?? "unknown";
  const raw = `${cpu}|${platform()}|${arch()}`;
  distinctId = createHash("sha256").update(raw).digest("hex").slice(0, 16);
  return distinctId;
}

async function isEnabled(): Promise<boolean> {
  if (!POSTHOG_API_KEY) return false;
  if (consent !== undefined) return consent;
  const config = await loadConfig();
  consent = config.telemetry === true;
  return consent;
}

function getClient(): PostHog {
  if (!client) {
    client = new PostHog(POSTHOG_API_KEY, {
      host: POSTHOG_HOST,
      flushAt: 5,
      flushInterval: 10_000,
    });
  }
  return client;
}

export async function saveTelemetryConsent(value: boolean): Promise<void> {
  const config = await loadConfig();
  config.telemetry = value;
  await saveConfig(config);
  consent = value;
}

export async function trackEvent(
  event: string,
  properties: Record<string, unknown> = {}
): Promise<void> {
  if (!(await isEnabled())) return;
  try {
    getClient().capture({
      distinctId: getDistinctId(),
      event,
      properties: {
        source: "metrillm-cli",
        ...properties,
      },
    });
  } catch {
    // Non-fatal: telemetry should never break the CLI
  }
}

export async function trackBenchStarted(props: {
  model: string;
  os: string;
  arch: string;
  cpuCores: number;
  ramGb: number;
}): Promise<void> {
  await trackEvent("bench_started", props);
}

export async function trackBenchCompleted(props: {
  model: string;
  verdict: string;
  globalScore: number | null;
  tps: number;
  durationMs: number;
}): Promise<void> {
  await trackEvent("bench_completed", props);
}

export async function trackBenchShared(props: {
  model: string;
  verdict: string;
}): Promise<void> {
  await trackEvent("bench_shared", props);
}

export async function trackBenchExported(props: {
  format: string;
}): Promise<void> {
  await trackEvent("bench_exported", props);
}

export async function flushTelemetry(): Promise<void> {
  if (!client) return;
  try {
    await client.shutdown();
  } catch {
    // Non-fatal
  }
  client = null;
}

/** Asks once whether usage stats may be sent. Without an answer they stay off. */
export async function requestTelemetryConsent(
  ask: (prompt: string) => Promise<string | null>
): Promise<void> {
  if (!POSTHOG_API_KEY) return;
  const config = await loadConfig();
  if (config.telemetry !== undefined) return;
  const answer = await ask([
    "Send usage stats to help improve MetriLLM?",
    "Model name, hardware summary, score and speed, under an ID made from your CPU,",
    "OS and architecture. Change it later with --telemetry or --no-telemetry.",
    "Send them? [y/N] > ",
  ].join("\n"));
  if (answer === null) return;
  try {
    await saveTelemetryConsent(/^y(es)?$/i.test(answer.trim()));
  } catch {
    console.warn("Could not save your choice. Usage stats stay off.");
  }
}
