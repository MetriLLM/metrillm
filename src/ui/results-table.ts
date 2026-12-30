import Table from "cli-table3";
import chalk from "chalk";
import type {
  BenchEnvironment,
  BenchResult,
  HardwareInfo,
  PerformanceMetrics,
  QualityMetrics,
} from "../types.js";
import { formatDuration } from "../utils.js";
import { HISTORICAL_NOTICE } from "./verdict.js";
import { effectiveScore, RESPONSE_TIME_LIMITS_MS } from "../scoring/quality-scorer.js";

function formatScore(value: number | null | undefined): string {
  return value == null ? "\u2014" : `${value}/100`;
}

function formatCpuCoresLabel(hw: HardwareInfo): string {
  if (hw.cpuPCores !== null && hw.cpuECores !== null) {
    return `${hw.cpuCores} total (${hw.cpuPCores} performance + ${hw.cpuECores} efficiency)`;
  }
  if (hw.cpuPCores !== null && hw.cpuCores > hw.cpuPCores) {
    return `${hw.cpuCores} threads (${hw.cpuPCores} cores)`;
  }
  if (hw.cpuPCores !== null) {
    return `${hw.cpuCores} total (${hw.cpuPCores} performance)`;
  }
  if (hw.cpuECores !== null) {
    return `${hw.cpuCores} total (${hw.cpuECores} efficiency)`;
  }
  return String(hw.cpuCores);
}

interface CategoryIssueSummary {
  name: string;
  crashes: number;
  timeouts: number;
  errors: number;
}

function summarizeCategoryIssues(name: string, details: QualityMetrics["reasoning"]["details"]): CategoryIssueSummary {
  let crashes = 0;
  let timeouts = 0;
  let errors = 0;

  for (const detail of details) {
    const actual = detail.actual ?? "";
    if (/^TIMEOUT\b/i.test(actual)) {
      timeouts++;
      continue;
    }
    if (/^ERROR:/i.test(actual)) {
      errors++;
      if (/model has crashed|has crashed without additional information|model crashed/i.test(actual)) {
        crashes++;
      }
    }
  }

  return { name, crashes, timeouts, errors };
}

export function printHardwareTable(hw: HardwareInfo): void {
  const table = new Table({
    head: [chalk.bold("Hardware"), chalk.bold("Value")],
    style: { head: [], border: [] },
  });

  const coresDetail = formatCpuCoresLabel(hw);

  const cpuLine = hw.cpuFreqGHz
    ? `${hw.cpu} @ ${hw.cpuFreqGHz} GHz`
    : hw.cpu;

  const ramLine = hw.memoryType
    ? `${hw.totalMemoryGB} GB ${hw.memoryType} (${hw.freeMemoryGB} GB free)`
    : `${hw.totalMemoryGB} GB (${hw.freeMemoryGB} GB free)`;

  const swapColor = hw.swapUsedGB > hw.swapTotalGB * 0.5
    ? chalk.yellow
    : chalk.green;
  const swapLine = hw.swapTotalGB > 0
    ? swapColor(`${hw.swapUsedGB} GB / ${hw.swapTotalGB} GB`)
    : "None";

  const gpuLine = hw.gpuCores
    ? `${hw.gpu} (${hw.gpuCores} cores)`
    : hw.gpu;

  const powerModeColor =
    hw.powerMode === "low-power"
      ? chalk.red
      : hw.powerMode === "performance"
        ? chalk.green
        : hw.powerMode === "balanced"
          ? chalk.yellow
          : chalk.dim;
  const powerModeLabel = hw.powerMode ?? "unknown";

  if (hw.machineModel) {
    table.push(["Machine", chalk.bold(hw.machineModel)]);
  }
  table.push(
    ["CPU", cpuLine],
    ["Cores", coresDetail],
    ["RAM", ramLine],
    ["Swap", swapLine],
    ["GPU", gpuLine],
    ["OS", hw.os],
    ["Arch", hw.arch],
    ["Power Mode", powerModeColor(powerModeLabel)]
  );

  if (hw.cpuCurrentSpeedGHz != null) {
    const freqRatio =
      hw.cpuFreqGHz && hw.cpuFreqGHz > 0
        ? ` (${((hw.cpuCurrentSpeedGHz / hw.cpuFreqGHz) * 100).toFixed(0)}% of nominal)`
        : "";
    table.push(["CPU Current Freq", `${hw.cpuCurrentSpeedGHz.toFixed(1)} GHz${freqRatio}`]);
  }

  console.log(table.toString());
}

export function printPerformanceTable(perf: PerformanceMetrics, benchEnvironment?: BenchEnvironment): void {
  const table = new Table({
    head: [chalk.bold("Metric"), chalk.bold("Value")],
    style: { head: [], border: [] },
  });

  const tpsColor =
    perf.tokensPerSecond >= 30
      ? chalk.green
      : perf.tokensPerSecond >= 15
        ? chalk.yellow
        : chalk.red;

  const ttftColor =
    perf.ttft < 1000
      ? chalk.green
      : perf.ttft < 3000
        ? chalk.yellow
        : chalk.red;

  const memColor =
    perf.memoryPercent < 50
      ? chalk.green
      : perf.memoryPercent < 80
        ? chalk.yellow
        : chalk.red;

  table.push(
    [
      "Tokens/sec",
      perf.tokensPerSecondEstimated
        ? chalk.yellow(`${perf.tokensPerSecond.toFixed(1)} tok/s (estimated)`)
        : tpsColor(`${perf.tokensPerSecond.toFixed(1)} tok/s`),
    ],
    [
      "First Chunk Latency",
      perf.firstChunkMs !== undefined
        ? formatDuration(perf.firstChunkMs)
        : chalk.dim("N/A (stream metric unavailable)"),
    ],
    ["Time to First Token", ttftColor(formatDuration(perf.ttft))],
    [
      "Model Load Time",
      perf.loadTimeAvailable === false
        ? chalk.dim("N/A (runtime metric unavailable)")
        : formatDuration(perf.loadTime),
    ],
    ["Total Tokens", String(perf.totalTokens)],
    ["Prompt Tokens", String(perf.promptTokens)],
    ["Completion Tokens", String(perf.completionTokens)],
    [
      "Model Memory Footprint",
      perf.memoryFootprintAvailable === false
        ? chalk.dim("N/A (model already loaded; runtime metric unavailable)")
        : memColor(
          `${perf.memoryUsedGB.toFixed(1)} GB (+${perf.memoryPercent.toFixed(0)}%)${perf.memoryFootprintEstimated ? " (estimated)" : ""}`
        ),
    ],
    [
      "Host RAM Pressure",
      perf.memoryHostPercent !== undefined && perf.memoryHostUsedGB !== undefined
        ? `${perf.memoryHostUsedGB.toFixed(1)} GB (${perf.memoryHostPercent.toFixed(0)}%)`
        : chalk.dim("N/A (host metric unavailable)"),
    ],
  );

  if (perf.thinkingTokensEstimate && perf.thinkingTokensEstimate > 0) {
    table.push([
      chalk.magenta("Thinking Tokens (est.)"),
      chalk.magenta(`~${perf.thinkingTokensEstimate} tokens`),
    ]);
  }

  if (benchEnvironment?.cpuAvgLoad != null && benchEnvironment.cpuAvgLoad >= 0) {
    const cpuColor = benchEnvironment.cpuAvgLoad < 50 ? chalk.green
      : benchEnvironment.cpuAvgLoad < 80 ? chalk.yellow
      : chalk.red;
    table.push([
      "CPU Load During Bench",
      cpuColor(`avg ${benchEnvironment.cpuAvgLoad.toFixed(0)}%` +
        (benchEnvironment.cpuPeakLoad != null ? ` (peak ${benchEnvironment.cpuPeakLoad.toFixed(0)}%)` : "")),
    ]);
  }

  console.log(table.toString());
}

export function printQualityTable(quality: QualityMetrics, timePenalties?: Record<string, number>): void {
  console.log(chalk.dim("Pass rate counts correct answers within the deadline. Correct includes late answers."));

  const table = new Table({
    head: [
      chalk.bold("Category"),
      chalk.bold("Pass rate"),
      chalk.bold("Correct"),
    ],
    style: { head: [], border: [] },
  });

  const categories: { name: string; key: string; result: typeof quality.reasoning; label: string }[] = [
    { name: "Reasoning", key: "reasoning", result: quality.reasoning, label: "questions" },
    { name: "Coding", key: "coding", result: quality.coding, label: "tasks" },
    { name: "Instruction Following", key: "instructionFollowing", result: quality.instructionFollowing, label: "tasks" },
    { name: "Structured Output", key: "structuredOutput", result: quality.structuredOutput, label: "tasks" },
    { name: "Math", key: "math", result: quality.math, label: "problems" },
    { name: "Multilingual", key: "multilingual", result: quality.multilingual, label: "questions" },
  ];

  for (const cat of categories) {
    const effective = effectiveScore(cat.result, RESPONSE_TIME_LIMITS_MS[cat.key]);
    const penaltyCount = timePenalties?.[cat.key] ?? 0;
    const accuracyText = penaltyCount > 0
      ? `${cat.result.correct}/${cat.result.total} ${cat.label} ${chalk.yellow(`(${penaltyCount} slow)`)}`
      : `${cat.result.correct}/${cat.result.total} ${cat.label}`;
    table.push([cat.name, `${effective.toFixed(0)}%`, accuracyText]);
  }
  console.log(table.toString());

  const issueSummaries = categories
    .map((cat) => summarizeCategoryIssues(cat.name, cat.result.details))
    .filter((summary) => summary.errors > 0 || summary.timeouts > 0);

  if (issueSummaries.length > 0) {
    console.log(chalk.yellow("Execution issues detected during quality benchmark:"));
    for (const summary of issueSummaries) {
      const parts: string[] = [];
      if (summary.crashes > 0) parts.push(`${summary.crashes} crash${summary.crashes > 1 ? "es" : ""}`);
      const nonCrashErrors = summary.errors - summary.crashes;
      if (nonCrashErrors > 0) parts.push(`${nonCrashErrors} error${nonCrashErrors > 1 ? "s" : ""}`);
      if (summary.timeouts > 0) parts.push(`${summary.timeouts} timeout${summary.timeouts > 1 ? "s" : ""}`);
      console.log(chalk.yellow(`  • ${summary.name}: ${parts.join(", ")} (scored as incorrect)`));
    }
  }
}

export function printSummaryTable(results: BenchResult[]): void {
  const termWidth = process.stdout.columns || 80;
  const compact = termWidth < 100;

  console.log(chalk.yellow(HISTORICAL_NOTICE));
  console.log(chalk.dim("Global = 30% Hardware Fit + 70% Quality. DQ = disqualifiers."));

  const head = [
    chalk.bold("Model"),
    chalk.bold("tok/s"),
    chalk.bold("TTFT"),
    chalk.bold("Model RAM%"),
    chalk.bold("Profile"),
    chalk.bold("HW Fit"),
    chalk.bold("Quality"),
    chalk.bold("Global"),
    chalk.bold("DQ"),
    ...(compact ? [] : [chalk.bold("Flags")]),
  ];

  const table = new Table({
    head,
    style: { head: [], border: [], "padding-left": compact ? 0 : 1, "padding-right": compact ? 0 : 1 },
    wordWrap: true,
  });

  const formatSummaryModelMemory = (result: BenchResult): string => {
    if (result.performance.memoryFootprintAvailable === false) return "N/A";
    const value = `${result.performance.memoryPercent.toFixed(0)}%`;
    return result.performance.memoryFootprintEstimated ? `${value}~` : value;
  };

  for (const r of results) {
    const flags: string[] = [];
    if (r.hardware.powerMode === "low-power") flags.push(chalk.red("ECO"));
    if (r.modelInfo?.thinkingDetected) flags.push(chalk.magenta("THINK"));

    const modelName = compact && r.model.length > 20
      ? r.model.slice(0, 18) + ".."
      : r.model;
    const throughputLabel = r.performance.tokensPerSecondEstimated
      ? `~${r.performance.tokensPerSecond.toFixed(1)}`
      : `${r.performance.tokensPerSecond.toFixed(1)}`;

    const row = [
      modelName,
      throughputLabel,
      formatDuration(r.performance.ttft),
      formatSummaryModelMemory(r),
      r.fitness.tuning.profile,
      formatScore(r.fitness.hardwareFitScore),
      formatScore(r.fitness.qualityScore?.total),
      formatScore(r.fitness.globalScore),
      String(r.fitness.disqualifiers.length),
      ...(compact ? [] : [flags.join(" ") || "\u2014"]),
    ];

    table.push(row);
  }
  console.log(table.toString());
}
