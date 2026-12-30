// Offline calculation only. Eligibility, consent and control of physical hosts require a trusted registry.
import { createHash } from "node:crypto";
import { z } from "zod";

const budgets = z.strictObject({
  comfortMs: z.number().positive(),
  deadlineMs: z.number().positive(),
  stopMs: z.number().positive().max(Number.MAX_SAFE_INTEGER),
}).refine(({ comfortMs, deadlineMs, stopMs }) => comfortMs < deadlineMs && deadlineMs < stopMs);

const observation = z.strictObject({
  elapsedMs: z.number().nonnegative().optional(),
  outcome: z.enum(["correct", "incorrect", "truncated", "failed", "timeout", "unknown", "collection-error"]),
});

type Credit =
  | { status: "incomplete"; credit: null }
  | { status: "failed" | "late" | "on-time"; credit: number };

function evaluate(
  { comfortMs, deadlineMs, stopMs }: z.infer<typeof budgets>,
  { elapsedMs, outcome }: z.infer<typeof observation>,
): Credit {
  if (outcome === "unknown" || outcome === "collection-error") return { status: "incomplete", credit: null };
  if (elapsedMs === undefined || elapsedMs > stopMs || (outcome === "timeout" && elapsedMs !== stopMs)) {
    throw new Error("Observation contradicts the technical stop");
  }
  if (outcome !== "correct") return { status: "failed", credit: 0 };
  if (elapsedMs > deadlineMs) return { status: "late", credit: 0 };
  return { status: "on-time", credit: comfortMs / (comfortMs + elapsedMs) };
}

export function scoreAttempt(limits: z.infer<typeof budgets>, result: z.infer<typeof observation>): Credit {
  return evaluate(budgets.parse(limits), observation.parse(result));
}

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const label = z.string().min(1).max(256).refine(
  (s) => s === s.trim() && !/^(?:unknown|n\/a|unspecified|unavailable)$/i.test(s),
);
const distinct = (values: string[]) => new Set(values).size === values.length;

const identity = z.strictObject({
  model: z.strictObject({
    revision: label, format: label, quantization: label,
    files: z.array(digest).min(1).max(256).refine(distinct),
    tokenizer: digest, template: digest,
  }),
  runtime: z.strictObject({ name: label, build: label, acceleration: label, offload: label }),
  hardware: z.strictObject({
    cpu: label, gpu: label, ramBytes: z.int().positive(),
    videoMemory: z.union([z.literal("unified"), z.int().nonnegative()]),
  }),
});

export type ScoreTriplet = z.infer<typeof identity>;

function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

// Strict schemas emit fields in a fixed order. The order of model shards is significant.
export function tripletKey(input: unknown): string {
  return fingerprint(["triplet-1", identity.parse(input)]);
}

const usage = z.enum(["documents", "tools", "code"]);
const task = z.strictObject({ id, usage, limits: budgets });
// Even a perfect run must fit the documented half-point precision budget.
const relativeTolerance = 8 * Number.EPSILON;
const minReference = 1000 * relativeTolerance / 1e-9;
const manifest = z.strictObject({
  edition: z.literal("metrillm-score-1"),
  campaign: id,
  triplet: identity,
  profile: digest, corpus: digest, validators: digest, protocol: digest,
  tasks: z.array(task).min(3).max(10_000),
  weights: z.strictObject({
    documents: z.number().positive(), tools: z.number().positive(), code: z.number().positive(),
  }),
  repetitions: z.int().min(1).max(1_000),
  sessions: z.int().min(1).max(1_000),
  hosts: z.array(id).min(1).max(10_000).refine(distinct),
  reference: z.strictObject({ tripletKey: digest, utility: z.number().min(minReference).max(1) }).nullable(),
}).refine((schema) =>
  distinct(schema.tasks.map((t) => t.id)) &&
  new Set(schema.tasks.map((t) => t.usage)).size === usage.options.length &&
  Math.abs(Object.values(schema.weights).reduce((a, b) => a + b) - 1) <= Number.EPSILON &&
  schema.tasks.length * schema.sessions * schema.repetitions * schema.hosts.length <= 1_000_000,
);

export type ScoreManifest = z.infer<typeof manifest>;

export function campaignKey(input: unknown): string {
  return fingerprint(manifest.parse(input));
}

const attempt = z.strictObject({
  campaignKey: digest, host: id, series: z.union([z.literal(1), z.literal(2)]),
  session: z.int().positive(), task: id, repetition: z.int().positive(),
  result: observation,
});

export type ScoreAttempt = z.infer<typeof attempt>;

const controls = z.strictObject({
  retries: z.array(z.strictObject({ host: id, incident: id })).max(10_000).default([]),
  withdrawn: z.array(id).max(10_000).default([]),
  suspended: z.boolean().default(false),
});

type CampaignResult =
  | { status: "incomplete" | "suspended"; points: null }
  | { status: "diagnostic"; utility: number; points: null }
  | { status: "provisional"; utility: number; points: number };

// Compensated summation keeps the error budget independent of the roster size.
function mean(values: number[]): number {
  let total = 0;
  let correction = 0;
  for (const value of values) {
    const next = value - correction;
    const updated = total + next;
    correction = (updated - total) - next;
    total = updated;
  }
  return total / values.length;
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

export function scoreCampaign(
  input: unknown, records: unknown, decisions: z.input<typeof controls> = {},
): CampaignResult {
  const { retries, withdrawn, suspended } = controls.parse(decisions);
  if (suspended || withdrawn.length) return { status: "suspended", points: null };

  const plan = manifest.parse(input);
  const hosts = new Set(plan.hosts);
  const replay = new Set(retries.map((r) => r.host));
  if (replay.size !== retries.length || retries.some((r) => !hosts.has(r.host))) {
    throw new Error("Invalid retry decision");
  }
  const key = fingerprint(plan);
  const tasks = new Map(plan.tasks.map((t, i) => [t.id, { ...t, index: i }]));
  const perSession = plan.tasks.length * plan.repetitions;
  const perSeries = perSession * plan.sessions;
  const slots = new Map<string, ScoreAttempt["result"]>();
  const faults = new Set<string>();
  const active = new Map(plan.hosts.map((host) => [host, new Map<number, number>()]));
  if (!Array.isArray(records) || records.length > 2_000_000) throw new Error("Invalid attempt list");
  for (const raw of records) {
    const row = attempt.parse(raw);
    const item = tasks.get(row.task);
    if (!item || row.campaignKey !== key || !hosts.has(row.host) ||
        row.session > plan.sessions || row.repetition > plan.repetitions ||
        (row.series === 2 && !replay.has(row.host))) {
      throw new Error("Unregistered attempt");
    }
    const position = (row.session - 1) * perSession + item.index * plan.repetitions + row.repetition - 1;
    const slot = [row.host, row.series, position].join(":");
    const prior = slots.get(slot);
    if (prior && (prior.outcome !== row.result.outcome || prior.elapsedMs !== row.result.elapsedMs)) {
      throw new Error("Conflicting replay");
    }
    slots.set(slot, row.result);
    const { credit } = evaluate(item.limits, row.result);
    if (row.series === 1 && row.result.outcome === "collection-error") faults.add(row.host);
    if (row.series === (replay.has(row.host) ? 2 : 1) && credit !== null) {
      active.get(row.host)!.set(position, credit);
    }
  }

  if ([...replay].some((host) => !faults.has(host))) throw new Error("Retry without recorded collection fault");
  const totalWeight = usage.options.reduce((sum, u) => sum + plan.weights[u], 0);
  const contributions: number[] = [];
  for (const credits of active.values()) {
    if (credits.size !== perSeries) return { status: "incomplete", points: null };
    // Visit slots in manifest order so import order cannot change rounding.
    const sessions = Array.from({ length: plan.sessions }, (_, session) => {
      const byUsage: Record<z.infer<typeof usage>, number[]> = { documents: [], tools: [], code: [] };
      plan.tasks.forEach((item, index) => {
        const start = session * perSession + index * plan.repetitions;
        byUsage[item.usage].push(mean(Array.from({ length: plan.repetitions }, (_, i) => credits.get(start + i)!)));
      });
      return usage.options.reduce((sum, u) => sum + plan.weights[u] * mean(byUsage[u]), 0) / totalWeight;
    });
    contributions.push(mean(sessions));
  }
  const utility = Math.min(1, median(contributions));
  if (!plan.reference) return { status: "diagnostic", utility, points: null };
  const scaled = 1000 * utility / plan.reference.utility;
  // A representable half can drift a few ulps below the boundary across the nested means.
  const half = Math.floor(scaled) + 0.5;
  const tolerance = relativeTolerance * scaled;
  const points = Math.round(Math.abs(scaled - half) <= tolerance ? half : scaled);
  if (!Number.isSafeInteger(points)) throw new Error("Invalid point scale");
  return { status: "provisional", utility, points };
}
