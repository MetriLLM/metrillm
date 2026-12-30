import { describe, expect, it, vi } from "vitest";
import { runDocumentPilot } from "../src/commands/document-pilot.js";

const reply = {
  model: "pilot",
  content: "F13 [2]",
  timings: { prompt_n: 13, cache_n: 0 },
  tokens_evaluated: 13,
  stop_type: "eos",
};

describe("offline document pilot", () => {
  it("rejects sharing and remote overrides before contacting a server", async () => {
    const send = vi.fn();
    for (const option of ["--share", "--host", "--model", "--backend"]) {
      await expect(runDocumentPilot([option], send)).rejects.toThrow();
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("counts failed and truncated replies and never credits cached or unproven answers", async () => {
    const changes = [{}, {}, { stop_type: "limit" }, { timings: { prompt_n: 1, cache_n: 12 } }, { stop_type: null }, { tokens_evaluated: 14 }];
    const send = vi.fn(async (body: string) => {
      const { prompt } = JSON.parse(body);
      const content = prompt.includes("Name: Oak<") ? "UNKNOWN" : reply.content;
      return Response.json({ ...reply, content, ...changes.shift() });
    });
    const result = await runDocumentPilot([], send);
    expect(send).toHaveBeenCalledTimes(11);
    expect(result.attempts).toHaveLength(10);
    expect(result.attempts.slice(0,5).map(a => a.outcome)).toEqual(["correct","truncated","unknown","unknown","unknown"]);
    expect(result.attempts.slice(5).map(a => a.outcome)).toEqual(["correct","correct","correct","correct","correct"]);
    expect(result.complete).toBe(false);
  });

  it("retains a collection failure and never substitutes another attempt", async () => {
    const send = vi.fn(async () => Response.json(reply))
      .mockRejectedValueOnce(new Error("offline"));
    const result = await runDocumentPilot([], send);
    expect(result.complete).toBe(false);
    expect(result.warmup.outcome).toBe("collection-error");
    expect(result.attempts).toHaveLength(0);
  });
});

it("keeps all measured attempts after a truncated warmup", async () => {
  const send = vi.fn(async () => Response.json(reply))
    .mockResolvedValueOnce(Response.json({ ...reply, stop_type: "limit" }));
  const result = await runDocumentPilot([], send);
  expect(result.complete).toBe(true);
  expect(result.attempts).toHaveLength(10);
});

it("retains a final timeout as an observed failure", async () => {
  const clock = vi.spyOn(performance, "now");
  try {
    let count = 0;
    const send = async () => {
      const response = Response.json(reply);
      if (++count === 11) clock.mockReturnValue(Number.MAX_SAFE_INTEGER);
      return response;
    };
    const result = await runDocumentPilot([], send);
    expect(result.attempts.at(-1)).toMatchObject({ outcome: "timeout", status: "failed" });
    expect(result.complete).toBe(true);
  } finally {
    clock.mockRestore();
  }
});
