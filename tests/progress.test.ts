/**
 * Test intent:
 * - Validate formatting helpers used for CLI progress/status messages.
 *
 * Why it matters:
 * - These helpers are used everywhere in command output.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSpinner,
  errorMsg,
  stepHeader,
  subStep,
  successMsg,
  warnMsg,
} from "../src/ui/progress.js";

describe("progress helpers", () => {
  let output: string[] = [];

  beforeEach(() => {
    output = [];
    vi.spyOn(console, "log").mockImplementation((...args) => {
      output.push(args.map(String).join(" "));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates a spinner with expected defaults", () => {
    const spinner = createSpinner("Loading...");
    expect(spinner).toBeDefined();
    expect(spinner.text).toContain("Loading");
  });

  it("keeps per-prompt progress off the JSON output stream", () => {
    const diagnostics = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    subStep("Prompt 1");
    expect(output).toHaveLength(0);
    expect(diagnostics).toHaveBeenCalledWith(expect.stringContaining("Prompt 1"));
  });

  it("prints all message variants", () => {
    stepHeader("Benchmark");
    successMsg("ok");
    warnMsg("careful");
    errorMsg("failed");

    const joined = output.join("\n");
    expect(joined).toContain("Benchmark");
    expect(joined).toContain("ok");
    expect(joined).toContain("careful");
    expect(joined).toContain("failed");
  });
});
