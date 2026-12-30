import { describe, expect, it } from "vitest";
import { campaignKey, scoreAttempt, scoreCampaign, tripletKey, type ScoreAttempt, type ScoreManifest } from "../src/scoring/score-v1.js";

const limits = { comfortMs: 10_000, deadlineMs: 30_000, stopMs: 45_000 };

describe("v1 observation window", () => {
  it("separates the inclusive scoring deadline from the technical stop", () => {
    const correct = (elapsedMs: number) => scoreAttempt(limits, { elapsedMs, outcome: "correct" });
    expect(correct(30_000)).toEqual({ credit: 0.25, status: "on-time" });
    expect(correct(30_001)).toEqual({ credit: 0, status: "late" });
    expect(correct(45_000)).toEqual({ credit: 0, status: "late" });
    expect(() => correct(45_001)).toThrow();
  });

  it("counts failed work but withholds credit for missing evidence", () => {
    for (const outcome of ["incorrect", "failed", "truncated"] as const) {
      expect(scoreAttempt(limits, { outcome, elapsedMs: 1 })).toEqual({ credit: 0, status: "failed" });
    }
    expect(scoreAttempt(limits, { outcome: "timeout", elapsedMs: 45_000 }).credit).toBe(0);
    expect(() => scoreAttempt(limits, { outcome: "timeout", elapsedMs: 10 })).toThrow();
    expect(scoreAttempt(limits, { outcome: "unknown" }).credit).toBeNull();
    expect(() => scoreAttempt(limits, { outcome: "correct" })).toThrow();
    expect(() => scoreAttempt(limits, { outcome: "correct", elapsedMs: -1 })).toThrow();
    expect(() => scoreAttempt({ ...limits, deadlineMs: 45_000 }, { outcome: "correct", elapsedMs: 0 })).toThrow();
  });
});

const digest = "a".repeat(64);
const triplet = {
  model: { revision: "r1", format: "GGUF", quantization: "Q4", files: [digest], tokenizer: digest, template: digest },
  runtime: { name: "test", build: "1.0", acceleration: "cpu", offload: "none" },
  hardware: { cpu: "fixture", gpu: "none", ramBytes: 2 ** 34, videoMemory: 0 },
};
const plan: ScoreManifest = {
  edition: "metrillm-score-1", campaign: "experiment", triplet,
  profile: digest, corpus: digest, validators: digest, protocol: digest,
  tasks: [
    { id: "doc1", usage: "documents", limits },
    { id: "doc2", usage: "documents", limits },
    { id: "tools", usage: "tools", limits },
    { id: "code", usage: "code", limits },
  ],
  weights: { documents: 0.5, tools: 0.3, code: 0.2 },
  hosts: ["a", "b", "c", "d"], sessions: 2, repetitions: 2,
  reference: { tripletKey: digest, utility: 0.4 },
};

function fixture(schema = plan): ScoreAttempt[] {
  const key = campaignKey(schema);
  const rows: ScoreAttempt[] = [];
  for (const host of schema.hosts) {
    for (let session = 1; session <= schema.sessions; session++) {
      for (const { id } of schema.tasks) {
        for (let repetition = 1; repetition <= schema.repetitions; repetition++) {
          rows.push({
            campaignKey: key, host, series: 1, session, task: id, repetition,
            result: { outcome: "correct", elapsedMs: 10_000 },
          });
        }
      }
    }
  }
  return rows;
}

describe("offline campaign contract", () => {
  it("binds the score to the actual model, runtime and hardware, independently of object field order", () => {
    const { model, runtime, hardware } = triplet;
    const key = tripletKey(triplet);
    expect(tripletKey({ hardware, runtime, model })).toBe(key);
    expect(tripletKey({ ...triplet, model: { ...model, quantization: "Q8" } })).not.toBe(key);
    expect(tripletKey({ ...triplet, runtime: { ...runtime, build: "1.1" } })).not.toBe(key);
    expect(tripletKey({ ...triplet, hardware: { ...hardware, ramBytes: 2 ** 35 } })).not.toBe(key);
    expect(() => tripletKey({ ...triplet, model: { ...model, alias: "latest" } })).toThrow();
    expect(() => tripletKey({ ...triplet, hardware: { ...hardware, gpu: "unknown" } })).toThrow();
  });

  it("never converts the historical profile, malformed weights or an absent reference into points", () => {
    expect(() => campaignKey({ ...plan, edition: "v1" })).toThrow();
    expect(() => campaignKey({ ...plan, tasks: [...plan.tasks, plan.tasks[0]] })).toThrow();
    expect(() => campaignKey({ ...plan, weights: { ...plan.weights, code: 0.3 } })).toThrow();
    expect(() => campaignKey({ ...plan, reference: { tripletKey: digest, utility: 0 } })).toThrow();
    expect(() => campaignKey({ ...plan, reference: { tripletKey: digest, utility: 1e-14 } })).toThrow();
    const preliminary = { ...plan, reference: null };
    expect(scoreCampaign(preliminary, fixture(preliminary))).toEqual({ status: "diagnostic", utility: 0.5, points: null });
  });

  it("honors suspension even when the withdrawn reference cannot be validated", () => {
    const invalid = { ...plan, reference: { tripletKey: digest, utility: 0 } };
    expect(scoreCampaign(invalid, [], { suspended: true }).status).toBe("suspended");
    expect(scoreCampaign(invalid, [], { withdrawn: ["b"] }).status).toBe("suspended");
  });

  it("limits both floating-point weight drift and the range of the point scale", () => {
    const rounded = { ...plan, weights: { ...plan.weights, code: 0.2000000000000002 } };
    const rows = fixture(rounded);
    for (const row of rows) row.result.elapsedMs = 0;
    expect(scoreCampaign(rounded, rows)).toMatchObject({ utility: 1, points: 2500 });
    expect(() => campaignKey({ ...plan, reference: { tripletKey: digest, utility: 2 ** -43 } })).toThrow();
  });

  it("normalizes once, weighs usages independently of task count and retains failed observations", () => {
    const rows = fixture();
    expect(scoreCampaign(plan, rows)).toEqual({ status: "provisional", utility: 0.5, points: 1250 });
    for (const row of rows) {
      if (row.task === "code") row.result.outcome = "failed";
    }
    expect(scoreCampaign(plan, rows)).toEqual({ status: "provisional", utility: 0.4, points: 1000 });
    for (const row of rows) {
      if (row.task === "doc2" && row.session === 2 && row.repetition === 1) row.result.outcome = "incorrect";
    }
    expect(scoreCampaign(plan, rows)).toMatchObject({ utility: expect.closeTo(0.36875) });
  });

  it("rounds a mathematical half-point up despite floating-point accumulation", () => {
    const rows = fixture();
    for (const row of rows) {
      row.result.elapsedMs = row.task === "tools" ? 14_000 : row.task === "code" ? 5_000 : 20_000;
    }
    expect(scoreCampaign(plan, rows).points).toBe(1063);
    for (const row of rows) row.result.elapsedMs = row.task === "tools" ? 30_000 : 0;
    // 0.5 + 0.3 × 0.25 + 0.2 = 0.775, which scales to 1,937.5 points.
    expect(scoreCampaign(plan, rows).points).toBe(1938);
    rows.forEach((row) => { if (row.task === "code") row.result.elapsedMs = 0.001; });
    expect(scoreCampaign(plan, rows).points).toBe(1937);
  });

  it("aggregates the median of hosts without overweighting duplicate imports", () => {
    const rows = fixture();
    for (const row of rows) {
      if (row.host === "a") row.result.outcome = "failed";
      if (row.host === "b" && row.task === "code") row.result.outcome = "failed";
      if (row.host === "d") row.result.elapsedMs = 0;
    }
    const replay = [...rows, ...rows.filter((row) => row.host === "d")].reverse();
    expect(scoreCampaign(plan, replay)).toEqual({ status: "provisional", utility: 0.45, points: 1125 });
    expect(() => scoreCampaign(plan, [...rows, { ...rows[0], result: rows.at(-1)!.result }])).toThrow(/Conflicting/);
  });

  it("rejects foreign slots and suppresses incomplete, withdrawn and suspended campaigns", () => {
    const rows = fixture();
    expect(() => scoreCampaign({ ...plan, campaign: "other" }, rows)).toThrow(/Unregistered/);
    expect(() => scoreCampaign(plan, [{ ...rows[0], session: 3 }])).toThrow(/Unregistered/);
    expect(scoreCampaign(plan, rows.slice(1))).toEqual({ status: "incomplete", points: null });
    rows[0].result.outcome = "unknown";
    expect(scoreCampaign(plan, rows).points).toBeNull();
    expect(scoreCampaign(plan, fixture(), { withdrawn: ["b"] }).status).toBe("suspended");
    expect(scoreCampaign(plan, fixture(), { suspended: true }).status).toBe("suspended");
  });

  it("requires a documented fault and a complete replacement series, even for one bad slot", () => {
    const first = fixture();
    const second = fixture().filter((row) => row.host === "a");
    for (const row of second) row.series = 2;
    const controls = { retries: [{ host: "a", incident: "case-1" }] };
    expect(() => scoreCampaign(plan, [...first, ...second])).toThrow(/Unregistered/);
    expect(() => scoreCampaign(plan, [...first, ...second], controls)).toThrow(/without recorded/);
    first[0].result = { outcome: "collection-error" };
    expect(scoreCampaign(plan, first).points).toBeNull();
    expect(scoreCampaign(plan, [...first, second[0]], controls).points).toBeNull();
    expect(scoreCampaign(plan, [...first, ...second], controls).points).toBe(1250);
    second[0].result.outcome = "collection-error";
    expect(scoreCampaign(plan, [...first, ...second], controls).points).toBeNull();
  });
});
