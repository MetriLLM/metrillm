import { parseRuntimeBackend, type RuntimeBackend } from "../types.js";
import { randomUUID } from "node:crypto";
import { rename, unlink, mkdir, writeFile, readFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { BenchResult } from "../types.js";
import { normalizeEmail, normalizeNickname, isValidEmail, isValidNickname } from "./submitter.js";

const BASE_DIR = join(homedir(), ".metrillm");
const RESULTS_DIR = join(BASE_DIR, "results");
const CONFIG_PATH = join(BASE_DIR, "config.json");

export interface MetriLLMConfig {
  autoShare: true | "ask"; // true = always share, "ask" = prompt every run
  autoSharePreferenceSet?: boolean; // true once the user explicitly chose their share preference
  telemetry?: boolean;        // true = opt-in, false = opt-out, undefined = not yet decided
  submitterNickname?: string;
  submitterEmail?: string;
  runtimeBackend?: RuntimeBackend;
}

const DEFAULT_CONFIG: MetriLLMConfig = {
  autoShare: true,
};

async function ensureDirs(): Promise<void> {
  await mkdir(RESULTS_DIR, { recursive: true });
}

function parseAutoShareConfig(
  parsed: Record<string, unknown>
): Pick<MetriLLMConfig, "autoShare" | "autoSharePreferenceSet"> {
  const autoSharePreferenceSet = parsed.autoSharePreferenceSet === true;

  if (parsed.autoShare === true) {
    return {
      autoShare: true,
      autoSharePreferenceSet: autoSharePreferenceSet || undefined,
    };
  }

  if (parsed.autoShare === "ask") {
    return {
      autoShare: "ask",
      autoSharePreferenceSet: autoSharePreferenceSet || undefined,
    };
  }

  if (parsed.autoShare === false) {
    return {
      autoShare: "ask",
      autoSharePreferenceSet: autoSharePreferenceSet || undefined,
    };
  }

  // Missing autoShare means no prior persisted preference:
  // apply the new default for fresh installs.
  return {
    autoShare: true,
  };
}

function resultFilename(result: BenchResult): string {
  const ts = result.timestamp
    .replace(/[:.]/g, "-")
    .replace("T", "_")
    .replace(/[^0-9_-]/g, "");
  // MLX catalogs can advertise absolute paths. Keep the full ID in JSON only.
  const model = result.model.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
  const hashSuffix = result.metadata.rawLogHash
    ? result.metadata.rawLogHash.slice(0, 8)
    : `${Date.now()}`;
  return `${ts}_${model}_${hashSuffix}.json`;
}

export async function saveResult(result: BenchResult): Promise<string> {
  await ensureDirs();
  const filename = resultFilename(result);
  const filepath = join(RESULTS_DIR, filename);
  await writeFile(filepath, JSON.stringify(result, null, 2), "utf8");
  return filepath;
}

export async function loadResults(): Promise<BenchResult[]> {
  await ensureDirs();
  try {
    const files = await readdir(RESULTS_DIR);
    const jsonFiles = files.filter((f) => f.endsWith(".json")).sort();
    const results: BenchResult[] = [];
    for (const file of jsonFiles) {
      try {
        const content = await readFile(join(RESULTS_DIR, file), "utf8");
        results.push(JSON.parse(content) as BenchResult);
      } catch {
        // Skip malformed files
      }
    }
    return results;
  } catch {
    return [];
  }
}

export async function loadConfig(): Promise<MetriLLMConfig> {
  try {
    const content = await readFile(CONFIG_PATH, "utf8");
    const parsed = JSON.parse(content) as Record<string, unknown>;
    const autoShareConfig = parseAutoShareConfig(parsed);
    const telemetry = typeof parsed.telemetry === "boolean" ? parsed.telemetry : undefined;
    const submitterNickname = typeof parsed.submitterNickname === "string"
      && isValidNickname(parsed.submitterNickname)
      ? normalizeNickname(parsed.submitterNickname)
      : undefined;
    const submitterEmail = typeof parsed.submitterEmail === "string"
      && isValidEmail(parsed.submitterEmail)
      ? normalizeEmail(parsed.submitterEmail)
      : undefined;
    const runtimeBackend = parseRuntimeBackend(parsed.runtimeBackend);
    return {
      ...DEFAULT_CONFIG,
      ...autoShareConfig,
      telemetry,
      submitterNickname,
      submitterEmail,
      runtimeBackend,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export async function saveConfig(config: MetriLLMConfig): Promise<void> {
  await ensureDirs();
  const temporary = `${CONFIG_PATH}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(config, null, 2), { mode: 0o600, flag: "wx" });
    await rename(temporary, CONFIG_PATH);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

export function getResultsDir(): string {
  return RESULTS_DIR;
}
