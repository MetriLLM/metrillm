import { z } from "zod";
import type { BenchResult } from "../../src/types.js";

const MAX_SHORT_TEXT = 256;
const MAX_MEDIUM_TEXT = 2_000;
const MAX_LONG_TEXT = 20_000;
const MAX_DETAILS = 500;
const MAX_LABELS = 64;
const MAX_MESSAGES = 100;
const MAX_RESULT_JSON_BYTES = 5 * 1024 * 1024;

const finiteNumber = z.number().finite();
const nonNegativeNumber = finiteNumber.min(0);
const percentNumber = finiteNumber.min(0).max(100);
const boundedString = (max: number) => z.string().min(1).max(max);
const nullableBoundedString = (max: number) => z.string().max(max).nullable();

const powerModeSchema = z.enum(["low-power", "balanced", "performance", "unknown"]);
const verdictSchema = z.enum(["EXCELLENT", "GOOD", "MARGINAL", "NOT RECOMMENDED"]);
const categoryLevelSchema = z.enum(["Strong", "Adequate", "Weak", "Poor"]);
const hardwareProfileSchema = z.enum(["ENTRY", "BALANCED", "HIGH-END"]);

const modelInfoSchema = z.object({
  parameterSize: z.string().max(MAX_SHORT_TEXT).optional(),
  quantization: z.string().max(MAX_SHORT_TEXT).optional(),
  family: z.string().max(MAX_SHORT_TEXT).optional(),
  thinkingDetected: z.boolean().optional(),
}).strict();

const hardwareSchema = z.object({
  cpu: boundedString(MAX_MEDIUM_TEXT),
  cpuCores: z.number().int().min(0).max(1024),
  cpuPCores: z.number().int().min(0).max(1024).nullable(),
  cpuECores: z.number().int().min(0).max(1024).nullable(),
  cpuFreqGHz: nonNegativeNumber.max(100).nullable(),
  totalMemoryGB: nonNegativeNumber.max(10_000),
  freeMemoryGB: nonNegativeNumber.max(10_000),
  memoryType: nullableBoundedString(MAX_SHORT_TEXT),
  swapTotalGB: nonNegativeNumber.max(10_000),
  swapUsedGB: nonNegativeNumber.max(10_000),
  gpu: z.string().max(MAX_MEDIUM_TEXT),
  gpuCores: z.number().int().min(0).max(1_000_000).nullable(),
  // Older systeminformation versions emitted a decimal string on Raspberry Pi.
  gpuVramMB: z.union([finiteNumber, z.string().regex(/^\d{1,9}$/).transform(Number)])
    .pipe(nonNegativeNumber.max(1_000_000_000)).nullable(),
  os: boundedString(MAX_MEDIUM_TEXT),
  arch: boundedString(MAX_SHORT_TEXT),
  machineModel: nullableBoundedString(MAX_MEDIUM_TEXT).optional(),
  powerMode: powerModeSchema.optional(),
  cpuCurrentSpeedGHz: nonNegativeNumber.max(100).nullable().optional(),
}).strict();

const performanceSchema = z.object({
  tokensPerSecondEstimated: z.boolean().optional(),
  loadTimeAvailable: z.boolean().optional(),
  memoryFootprintAvailable: z.boolean().optional(),
  memoryFootprintEstimated: z.boolean().optional(),
  firstChunkMs: nonNegativeNumber.optional(),
  tokensPerSecond: nonNegativeNumber.max(1_000_000),
  ttft: nonNegativeNumber.max(24 * 60 * 60 * 1000),
  loadTime: nonNegativeNumber.max(24 * 60 * 60 * 1000),
  totalTokens: z.number().int().min(0).max(1_000_000_000),
  promptTokens: z.number().int().min(0).max(1_000_000_000),
  completionTokens: z.number().int().min(0).max(1_000_000_000),
  memoryUsedGB: nonNegativeNumber.max(10_000),
  memoryPercent: nonNegativeNumber.max(10_000),
  memoryHostUsedGB: nonNegativeNumber.max(10_000).optional(),
  memoryHostPercent: percentNumber.optional(),
  tpsStdDev: nonNegativeNumber.max(1_000_000).optional(),
  thinkingTokensEstimate: z.number().int().min(0).max(1_000_000_000).optional(),
}).strict();

const questionResultSchema = z.object({
  id: z.number().int().min(0).max(1_000_000_000),
  question: boundedString(MAX_LONG_TEXT),
  expected: z.string().max(MAX_LONG_TEXT),
  actual: z.string().max(MAX_LONG_TEXT),
  correct: z.boolean(),
  timeMs: nonNegativeNumber.max(24 * 60 * 60 * 1000),
}).strict();

const categoryResultSchema = z.object({
  score: percentNumber,
  correct: z.number().int().min(0).max(1_000_000),
  total: z.number().int().min(0).max(1_000_000),
  details: z.array(questionResultSchema).max(MAX_DETAILS),
}).strict().superRefine((value, ctx) => {
  if (value.correct > value.total) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["correct"],
      message: "correct cannot exceed total",
    });
  }
});

const qualityMetricsSchema = z.object({
  reasoning: categoryResultSchema,
  math: categoryResultSchema,
  coding: categoryResultSchema,
  instructionFollowing: categoryResultSchema,
  structuredOutput: categoryResultSchema,
  multilingual: categoryResultSchema,
}).strict();

const performanceScoreSchema = z.object({
  total: percentNumber,
  speed: nonNegativeNumber.max(50),
  ttft: nonNegativeNumber.max(30),
  memory: nonNegativeNumber.max(30),
}).strict();

const qualityScoreSchema = z.object({
  total: percentNumber,
  reasoning: nonNegativeNumber.max(20),
  coding: nonNegativeNumber.max(20),
  instructionFollowing: nonNegativeNumber.max(20),
  structuredOutput: nonNegativeNumber.max(15),
  math: nonNegativeNumber.max(15),
  multilingual: nonNegativeNumber.max(10),
  timePenalties: z.record(z.string().max(MAX_SHORT_TEXT), z.number().int().min(0).max(1_000_000)).optional(),
}).strict();

const categoryLabelSchema = z.object({
  category: boundedString(MAX_SHORT_TEXT),
  rawScore: percentNumber,
  level: categoryLevelSchema,
}).strict();

const hardwareFitTuningSchema = z.object({
  profile: hardwareProfileSchema,
  speed: z.object({
    excellent: nonNegativeNumber,
    good: nonNegativeNumber,
    marginal: nonNegativeNumber,
    hardMin: nonNegativeNumber,
  }).strict(),
  ttft: z.object({
    excellentMs: nonNegativeNumber,
    goodMs: nonNegativeNumber,
    marginalMs: nonNegativeNumber,
    hardMaxMs: nonNegativeNumber,
  }).strict(),
  loadTimeHardMaxMs: nonNegativeNumber,
}).strict();

const fitnessSchema = z.object({
  verdict: verdictSchema,
  globalScore: percentNumber.nullable(),
  hardwareFitScore: percentNumber,
  performanceScore: performanceScoreSchema,
  qualityScore: qualityScoreSchema.nullable(),
  categoryLabels: z.array(categoryLabelSchema).max(MAX_LABELS).nullable(),
  disqualifiers: z.array(z.string().max(MAX_MEDIUM_TEXT)).max(MAX_MESSAGES),
  warnings: z.array(z.string().max(MAX_MEDIUM_TEXT)).max(MAX_MESSAGES),
  interpretation: boundedString(MAX_LONG_TEXT),
  tuning: hardwareFitTuningSchema,
}).strict();

const metadataSchema = z.object({
  benchmarkSpecVersion: boundedString(MAX_SHORT_TEXT),
  promptPackVersion: boundedString(MAX_SHORT_TEXT),
  runtimeVersion: boundedString(MAX_SHORT_TEXT),
  runtimeBackend: boundedString(MAX_SHORT_TEXT).optional(),
  modelFormat: boundedString(MAX_SHORT_TEXT).optional(),
  benchmarkProfile: z.object({
    version: boundedString(MAX_SHORT_TEXT),
    sampling: z.object({ temperature: finiteNumber, topP: finiteNumber, seed: finiteNumber }).strict(),
    thinkingMode: z.enum(["enabled", "disabled"]),
    contextWindowTokens: nonNegativeNumber.nullable(),
    contextPolicy: z.literal("runtime-default"),
  }).strict().optional(),
  rawLogHash: z.string().regex(/^[a-f0-9]{6,128}$/i, "must be a hex digest between 6 and 128 characters"),
}).strict();

const submitterSchema = z.object({
  nickname: boundedString(40),
  emailHash: z.string().regex(/^[a-f0-9]{64}$/i, "must be a SHA-256 hex digest"),
}).strict();

const benchResultSchema = z.object({
  model: boundedString(MAX_MEDIUM_TEXT),
  modelInfo: modelInfoSchema.optional(),
  hardware: hardwareSchema,
  performance: performanceSchema,
  quality: qualityMetricsSchema.nullable(),
  fitness: fitnessSchema,
  benchEnvironment: z.object({
    thermalPressureBefore: z.enum(["nominal", "moderate", "heavy", "critical", "unknown"]).optional(),
    thermalPressureAfter: z.enum(["nominal", "moderate", "heavy", "critical", "unknown"]).optional(),
    swapDeltaGB: finiteNumber.optional(),
    batteryPowered: z.boolean().optional(),
    cpuAvgLoad: percentNumber.optional(),
    cpuPeakLoad: percentNumber.optional(),
  }).strict().optional(),
  timestamp: boundedString(MAX_SHORT_TEXT),
  metadata: metadataSchema,
  submitter: submitterSchema.optional(),
}).strict().superRefine((value, ctx) => {
  const timestamp = Date.parse(value.timestamp);
  if (!Number.isFinite(timestamp)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["timestamp"],
      message: "must be a valid ISO timestamp",
    });
  }
  const byteLength = Buffer.byteLength(JSON.stringify(value), "utf8");
  if (byteLength > MAX_RESULT_JSON_BYTES) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["result"],
      message: `must be at most ${MAX_RESULT_JSON_BYTES} bytes when serialized`,
    });
  }
});

export function parseBenchResult(value: unknown): BenchResult {
  const parsed = benchResultSchema.safeParse(value);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path.join(".") || "result";
    throw new Error(`Invalid benchmark file at ${field}. Nothing was uploaded.`);
  }
  return parsed.data;
}
