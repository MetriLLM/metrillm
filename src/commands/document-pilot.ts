// A local instrument check. No score, submission, stored preferences or public identities.
import { request } from "node:http";
import { arch, cpus, platform, totalmem } from "node:os";
import { z } from "zod";
import { scoreAttempt } from "../scoring/score-v1.js";

const limits = { comfortMs: 10000, deadlineMs: 30000, stopMs: 45000 };
const parameters = { cache_prompt: false, n_predict: 32, temperature: 0, seed: 42, stream: false };
const records = "[1] Cedar: A09. [2] Birch: F13. [3] Maple: R25.";
const tasks = [
  { key: "warmup", name: "Cedar", expected: "A09 [1]" },
  { key: "lookup", name: "Birch", expected: "F13 [2]" },
  { key: "abstain", name: "Oak", expected: "UNKNOWN" },
];

const responseSchema = z.object({
  model: z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/),
  content: z.string().max(4096),
  stop_type: z.enum(["eos", "limit"]),
  tokens_evaluated: z.int().positive(),
  timings: z.object({ prompt_n: z.int().positive(), cache_n: z.int().nonnegative() }),
  truncated: z.boolean().optional(),
});

type Send = (body: string, signal: AbortSignal) => Promise<Response>;

// Pin the TCP destination. Global fetch can inherit an environment proxy.
const direct: Send = (body, signal) => new Promise((resolve, reject) => {
  const req = request({
    hostname: "127.0.0.1", port: 8080, path: "/completion", method: "POST",
    headers: { "content-type": "application/json" }, signal, agent: false,
  }, (res) => {
    const chunks: Buffer[] = [];
    let size = 0;
    res.on("error", reject);
    res.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 256 * 1024) res.destroy(new Error("Oversized completion"));
      else chunks.push(chunk);
    });
    res.on("end", () => {
      if (!res.statusCode || res.statusCode < 200) reject(new Error("Missing final HTTP status"));
      else if (res.statusCode !== 200) resolve(new Response(null, { status: res.statusCode }));
      else resolve(new Response(Buffer.concat(chunks)));
    });
  });
  req.on("error", reject);
  req.end(body);
});

async function attempt(task: typeof tasks[number], send: Send) {
  const prompt = [
    "<|im_start|>user",
    "Use only these records. Reply with the code and bracketed record number, for example B12 [4].",
    "If the name is absent, reply UNKNOWN. No other words.",
    records,
    `Name: ${task.name}<|im_end|>`,
    "<|im_start|>assistant",
    "<think>\n\n</think>\n",
  ].join("\n");
  const signal = AbortSignal.timeout(limits.stopMs);
  const started = performance.now();
  const elapsed = () => performance.now() - started;
  try {
    const response = await send(JSON.stringify({ ...parameters, prompt }), signal);
    if (response.status !== 200) {
      await response.body?.cancel();
      return { outcome: "collection-error", elapsedMs: elapsed(), httpStatus: response.status } as const;
    }
    const body: unknown = await response.json();
    const elapsedMs = elapsed();
    if (elapsedMs > limits.stopMs) return { outcome: "timeout", elapsedMs: limits.stopMs } as const;
    const parsed = responseSchema.safeParse(body);
    if (!parsed.success) return { outcome: "unknown", elapsedMs } as const;
    const data = parsed.data;
    const fresh = data.timings.prompt_n;
    const cached = data.timings.cache_n;
    const received = data.tokens_evaluated;
    const answer = data.content.trim();
    const outcome = cached !== 0 || received !== fresh || data.truncated ? "unknown"
      : data.stop_type === "limit" ? "truncated"
      : answer === task.expected ? "correct" : "incorrect";
    return { outcome, elapsedMs, fresh, cached, received, model: data.model, stop: data.stop_type, answer } as const;
  } catch {
    return signal.aborted ? { outcome: "timeout", elapsedMs: limits.stopMs } as const
      : { outcome: "collection-error", elapsedMs: elapsed() } as const;
  }
}

export async function runDocumentPilot(args: string[], send: Send = direct) {
  if (args.length) throw new Error("Usage: metrillm document-pilot (local only, no options)");
  const warmup = await attempt(tasks[0], send);
  const attempts = [];
  let complete = warmup.outcome === "correct" || warmup.outcome === "incorrect" || warmup.outcome === "truncated";
  if (complete) {
    for (let i = 0; i < 10; i++) {
      const task = tasks[1 + i % 2];
      const result = await attempt(task, send);
      const { outcome, elapsedMs } = result;
      const status = outcome === "collection-error" ? "incomplete" :
        scoreAttempt(limits, { outcome, elapsedMs }).status;
      attempts.push({ task: task.key, repetition: Math.floor(i / 2) + 1, ...result, status });
      if (status === "incomplete" || (outcome !== "timeout" && result.model !== warmup.model)) complete = false;
      if (outcome === "collection-error" || outcome === "timeout") {
        break;
      }
    }
  }
  return {
    protocol: "document-pilot-1", backend: "llama.cpp", complete: complete && attempts.length === 10, limits, parameters,
    system: { os: platform(), arch: arch(), cpu: cpus()[0]?.model, memoryBytes: totalmem() },
    warmup, attempts,
  };
}
