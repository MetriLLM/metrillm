import { isLocalOnlyBackend } from "../types.js";
import { createHash } from "node:crypto";
import chalk from "chalk";
import {
  listModels,
  getRuntimeVersion,
  getRuntimeName,
  getRuntimeModelFormat,
  getRuntimeDisplayName,
  getRuntimeModelInstallHint,
  getRuntimeSetupHints,
  resolveRuntimeModel,
  setRuntimeKeepAlive,
  setRuntimeByName,
  unloadModel,
} from "../core/runtime.js";
import { getHardwareInfo } from "../core/hardware.js";
import { runPerformanceBench } from "../benchmarks/performance.js";
import { runReasoningBench } from "../benchmarks/reasoning.js";
import { runMathBench } from "../benchmarks/math.js";
import { runCodingBench } from "../benchmarks/coding.js";
import { runInstructionFollowingBench } from "../benchmarks/instruction-following.js";
import { runStructuredOutputBench } from "../benchmarks/structured-output.js";
import { runMultilingualBench } from "../benchmarks/multilingual.js";
import { computeFitness } from "../scoring/fitness.js";
import { printHardwareTable, printPerformanceTable, printQualityTable, printSummaryTable } from "../ui/results-table.js";
import { printVerdict } from "../ui/verdict.js";
import { stepHeader, errorMsg, warnMsg, infoMsg, createSpinner, successMsg } from "../ui/progress.js";
import { saveResult } from "../core/store.js";
import { hasModelPath, uploadBenchResult } from "../core/uploader.js";
import { promptShare } from "../ui/share-prompt.js";
import { askLine, resolveSubmitterForShare } from "../ui/submitter-prompt.js";
import { openUrl } from "../utils.js";
import { requestTelemetryConsent, trackBenchStarted, trackBenchCompleted, trackBenchShared, flushTelemetry } from "../core/telemetry.js";
import { supportsUnicode } from "../ui/terminal.js";
import { promptThinkingMode } from "../ui/thinking-prompt.js";
import type { BenchResult, BenchEnvironment, HardwareInfo, ModelInfo, OllamaModel, QualityMetrics, RunMetadata } from "../types.js";
import { buildBenchmarkProfileMetadata, BENCHMARK_PROFILE_VERSION } from "../benchmarks/profile.js";
import { getRuntimeUnavailableHelp } from "../core/runtime-unavailable.js";

const BENCHMARK_SPEC_VERSION = "0.2.1";
const PROMPT_PACK_VERSION = "0.1.0";

export interface BenchOptions {
  model?: string;
  perfOnly?: boolean;
  setExitCode?: boolean;
  perfWarmupTimeoutMs?: number;
  perfPromptTimeoutMs?: number;
  perfMinSuccessfulPrompts?: number;
  qualityTimeoutMs?: number;
  codingTimeoutMs?: number;
  streamStallTimeoutMs?: number;
  perfStrict?: boolean;
  share?: boolean;       // true = --share, false = --no-share, undefined = prompt
  ciNoMenu?: boolean;    // running in CI mode
  json?: boolean;        // output JSON only, no UI
  keepAlive?: string | number; // forwarded to runtime keep_alive (if supported)
  unloadAfterBench?: boolean;  // unload model after each model benchmark lifecycle
  thinking?: boolean;  // undefined = interactive prompt, true/false = CLI override
  backend?: string;
}

export interface BenchOutcome {
  results: BenchResult[];
  failedModels: string[];
  error?: string;
}

export async function benchCommand(options: BenchOptions): Promise<BenchOutcome> {
  if (options.backend !== undefined) {
    setRuntimeByName(options.backend);
  }
  const runtimeName = getRuntimeName();
  const runtimeDisplayName = getRuntimeDisplayName(runtimeName);
  const runtimeModelHint = getRuntimeModelInstallHint(runtimeName);
  const runtimeSetupHints = getRuntimeSetupHints(runtimeName);

  const shouldSetExitCode = options.setExitCode !== false;
  const silent = options.json === true;
  const isLlamaCpp = runtimeName === "llama-cpp";
  const localOnly = isLocalOnlyBackend(runtimeName);
  const allowTelemetry = !isLlamaCpp && !localOnly;
  function rejectModel(error: string): BenchOutcome {
    if (!silent) errorMsg(error);
    if (shouldSetExitCode) process.exitCode = 1;
    return { results: [], failedModels: options.model ? [options.model] : [], error };
  }
  if (localOnly && (options.share || !options.model)) {
    return rejectModel(`${runtimeDisplayName} benchmarks are local only. Specify --model and omit --share.`);
  }
  const canShareResults = !localOnly && !options.perfOnly;
  const shouldUnloadAfterModel =
    options.unloadAfterBench ?? (!options.model || options.ciNoMenu === true);

  // Detect hardware
  if (!silent) stepHeader("Hardware Detection");
  const spinner = createSpinner("Detecting hardware...");
  if (!silent) spinner.start();
  let hardware: HardwareInfo;
  try {
    hardware = await getHardwareInfo();
    if (!silent) {
      spinner.succeed("Hardware detected");
      printHardwareTable(hardware);
      if (hardware.powerMode === "low-power") {
        infoMsg("Low-power mode detected — results will reflect energy-saving performance.");
      }
      if (
        hardware.cpuCurrentSpeedGHz != null &&
        hardware.cpuFreqGHz != null &&
        hardware.cpuFreqGHz > 0 &&
        hardware.cpuCurrentSpeedGHz / hardware.cpuFreqGHz < 0.8
      ) {
        infoMsg(
          `CPU running at ${hardware.cpuCurrentSpeedGHz.toFixed(1)} GHz / ${hardware.cpuFreqGHz.toFixed(1)} GHz nominal — possible throttling.`
        );
      }
    }
  } catch (err) {
    if (!silent) spinner.fail("Hardware detection failed");
    if (!silent && err instanceof Error) errorMsg(err.message);
    if (shouldSetExitCode) process.exitCode = 1;
    return { results: [], failedModels: [] };
  }

  // Detect runtime version
  let runtimeVersion = "unknown";
  try {
    runtimeVersion = await getRuntimeVersion();
  } catch (err) {
    if (!silent) {
      warnMsg(`Could not detect ${runtimeDisplayName} version (continuing without it).`);
      if (err instanceof Error) warnMsg(err.message);
    }
  }

  // Determine which models to bench
  let modelNames: string[];
  let allModels: OllamaModel[] = [];
  if (options.model) {
    modelNames = [options.model];
    try {
      allModels = await listModels();
    } catch (err) {
      if (localOnly) {
        const cause = err instanceof Error ? err.message : "unknown error";
        return rejectModel(`Cannot read ${runtimeDisplayName} model catalog: ${cause}`);
      }
      // Optional on older backends.
    }
  } else {
    if (!silent) stepHeader("Discovering Models");
    const spinnerModels = createSpinner("Fetching model list...");
    if (!silent) spinnerModels.start();
    try {
      allModels = await listModels();
      modelNames = allModels.map((m) => m.name);
      if (!silent) spinnerModels.succeed(`Found ${allModels.length} model(s)`);
    } catch (err) {
      if (!silent) {
        spinnerModels.fail(`Cannot connect to ${runtimeDisplayName}`);
        for (const line of getRuntimeUnavailableHelp(runtimeName, runtimeSetupHints)) {
          errorMsg(line);
        }
        if (err instanceof Error) errorMsg(err.message);
      }
      if (shouldSetExitCode) process.exitCode = 1;
      return { results: [], failedModels: [] };
    }

    if (modelNames.length === 0) {
      if (!silent) errorMsg(`No models found. ${runtimeModelHint}`);
      if (shouldSetExitCode) process.exitCode = 1;
      return { results: [], failedModels: [] };
    }
  }

  // Single-model servers may silently ignore a stale name. Use the advertised ID (including --alias).
  if ((isLlamaCpp || localOnly) && options.model && !allModels.some(entry => entry.name === options.model)) {
    const message = `Model not advertised by ${runtimeDisplayName}. Check the server alias with metrillm list --backend ${runtimeName}.`;
    return rejectModel(message);
  }

  if (isLlamaCpp && canShareResults && !silent && options.share && modelNames.some(hasModelPath)) {
    errorMsg("Set a public model name without a path using llama-server --alias before benchmarking.");
    if (shouldSetExitCode) process.exitCode = 1;
    return { results: [], failedModels: modelNames };
  }

  // Ask about usage stats only when someone is there to answer.
  if (allowTelemetry && !silent && !options.ciNoMenu && process.stdin.isTTY && process.stdout.isTTY) {
    await requestTelemetryConsent(askLine);
  }

  setRuntimeKeepAlive(options.keepAlive);

  // Resolve thinking mode
  let thinkEnabled: boolean;
  if (options.thinking !== undefined) {
    thinkEnabled = options.thinking;
  } else if (!silent && !options.ciNoMenu) {
    thinkEnabled = await promptThinkingMode();
  } else {
    thinkEnabled = false;
  }
  if (!silent && thinkEnabled) {
    infoMsg("Thinking mode enabled — models that support it will use extended reasoning.");
  }
  if (!silent) {
    infoMsg(
      `Benchmark profile ${BENCHMARK_PROFILE_VERSION}: temperature=0, top_p=1, seed=42, context=runtime default.`
    );
  }

  try {
    // Run benchmarks for each model
    const results: BenchResult[] = [];
    const failedModels: string[] = [];
    let localError: string | undefined;

    for (const modelName of modelNames) {
      if (!silent) {
        const label = `  Benchmarking: ${modelName}  `;
        const innerWidth = Math.max(label.length, 30);
        const [tl, h, tr, v, bl, br] = supportsUnicode
          ? ["\u2554", "\u2550", "\u2557", "\u2551", "\u255A", "\u255D"]
          : ["+", "=", "+", "|", "+", "+"];
        console.log(chalk.bold.cyan(`\n${tl}${h.repeat(innerWidth)}${tr}`));
        console.log(chalk.bold.cyan(`${v}${label.padEnd(innerWidth)}${v}`));
        console.log(chalk.bold.cyan(`${bl}${h.repeat(innerWidth)}${br}`));
      }

      const benchStartTime = Date.now();
      if (allowTelemetry) await trackBenchStarted({
        model: modelName,
        os: hardware.os,
        arch: hardware.arch,
        cpuCores: hardware.cpuCores,
        ramGb: hardware.totalMemoryGB,
      });

      try {
        // Performance benchmark
        if (!silent) stepHeader("Performance Benchmark");
        const perfResult = await runPerformanceBench(modelName, {
          warmupTimeoutMs: options.perfWarmupTimeoutMs,
          promptTimeoutMs: options.perfPromptTimeoutMs,
          minSuccessfulPrompts: options.perfMinSuccessfulPrompts,
          failOnPromptError: options.perfStrict,
          think: thinkEnabled,
          streamStallTimeoutMs: options.streamStallTimeoutMs,
        });
        const perf = perfResult.metrics;
        const benchEnvironment: BenchEnvironment | undefined = perfResult.benchEnvironment;
        if (!silent) printPerformanceTable(perf, benchEnvironment);

        // Quality benchmarks (unless --perf-only)
        let quality: QualityMetrics | null = null;
        if (!options.perfOnly) {
          const qualityTimeoutMs = options.qualityTimeoutMs;
          const codingTimeoutMs = options.codingTimeoutMs ?? options.qualityTimeoutMs;
          const commonQualityOpts = {
            think: thinkEnabled,
            ...(qualityTimeoutMs !== undefined ? { timeoutMs: qualityTimeoutMs } : {}),
          };

          if (!silent) stepHeader("Quality Benchmark — Reasoning");
          const reasoning = await runReasoningBench(modelName, commonQualityOpts);

          if (!silent) stepHeader("Quality Benchmark — Math");
          const math = await runMathBench(modelName, commonQualityOpts);

          if (!silent) stepHeader("Quality Benchmark — Coding");
          const coding = await runCodingBench(modelName, {
            think: thinkEnabled,
            ...(codingTimeoutMs !== undefined ? { timeoutMs: codingTimeoutMs } : {}),
          });

          if (!silent) stepHeader("Quality Benchmark — Instruction Following");
          const instructionFollowing = await runInstructionFollowingBench(modelName, commonQualityOpts);

          if (!silent) stepHeader("Quality Benchmark — Structured Output");
          const structuredOutput = await runStructuredOutputBench(modelName, commonQualityOpts);

          if (!silent) stepHeader("Quality Benchmark — Multilingual");
          const multilingual = await runMultilingualBench(modelName, commonQualityOpts);

          quality = { reasoning, math, coding, instructionFollowing, structuredOutput, multilingual };
        }

        // Compute fitness
        const fitness = computeFitness(perf, quality, hardware, benchEnvironment);
        if (!silent) {
          if (quality) {
            printQualityTable(quality, fitness.qualityScore?.timePenalties);
          }
          printVerdict(modelName, fitness);
        }

        // Build model info from discovered models
        const matchedModel = allModels.find((m) => m.name === modelName);
        let resolvedModel = matchedModel;
        if (matchedModel?.modelFormat === undefined) {
          try {
            resolvedModel = await resolveRuntimeModel(modelName) ?? matchedModel;
          } catch {
            resolvedModel = matchedModel;
          }
        }
        const modelMetadataSource = resolvedModel ?? matchedModel;
        const modelInfo: ModelInfo = modelMetadataSource
          ? {
              parameterSize: modelMetadataSource.parameterSize,
              quantization: modelMetadataSource.quantization,
              family: modelMetadataSource.family,
              // Persist actual observed thinking behavior from the benchmark run.
              thinkingDetected: perfResult.thinkingDetected,
            }
          : { thinkingDetected: perfResult.thinkingDetected };

        // Build result without hash first, then compute hash
        const partialResult: Omit<BenchResult, "metadata"> & { metadata: Omit<RunMetadata, "rawLogHash"> } = {
          model: modelName,
          modelInfo,
          hardware,
          performance: perf,
          quality,
          fitness,
          benchEnvironment,
          timestamp: new Date().toISOString(),
          metadata: {
            benchmarkSpecVersion: BENCHMARK_SPEC_VERSION,
            promptPackVersion: PROMPT_PACK_VERSION,
            runtimeVersion,
            runtimeBackend: getRuntimeName(),
            modelFormat:
              resolvedModel?.modelFormat
              ?? (getRuntimeName() === "ollama" ? getRuntimeModelFormat() : "unknown"),
            benchmarkProfile: buildBenchmarkProfileMetadata(thinkEnabled),
          },
        };
        const rawLogHash = createHash("sha256")
          .update(JSON.stringify(partialResult))
          .digest("hex");

        const benchResult: BenchResult = {
          ...partialResult,
          metadata: { ...partialResult.metadata, rawLogHash },
        };
        results.push(benchResult);

        if (allowTelemetry) await trackBenchCompleted({
          model: modelName,
          verdict: fitness.verdict,
          globalScore: fitness.globalScore,
          tps: perf.tokensPerSecond,
          durationMs: Date.now() - benchStartTime,
        });

        // Persist result locally
        try {
          const savedPath = await saveResult(benchResult);
          if (!silent) successMsg(`Result saved: ${savedPath}`);
        } catch (err) {
          if (!silent) {
            warnMsg("Could not save benchmark result locally.");
            if (err instanceof Error) {
              warnMsg(err.message);
            }
          }
        }

        // Upload immediately after each model (when --share is enabled and quality was run)
        if (canShareResults && !silent && options.share === true) {
          const uploadSpinner = createSpinner("Uploading result...");
          uploadSpinner.start();
          try {
            const uploaded = await uploadBenchResult(benchResult, { confirmPublic: true, skipRank: true });
            uploadSpinner.succeed(`${uploaded.alreadyShared ? "Already shared:" : "Shared!"} ${uploaded.url}`);
            if (uploaded.contactFailed) warnMsg("Result shared, but contact details could not be saved.");
            if (!isLlamaCpp && !uploaded.alreadyShared) await trackBenchShared({ model: benchResult.model, verdict: benchResult.fitness.verdict });
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Unknown error";
            uploadSpinner.fail(`Upload failed: ${msg}`);
          }
        }
      } catch (err) {
        failedModels.push(modelName);
        if (localOnly && err instanceof Error) localError = err.message;
        if (!silent) {
          errorMsg(`Failed to benchmark ${modelName}`);
          if (err instanceof Error) errorMsg(err.message);
        }
      } finally {
        if (shouldUnloadAfterModel) {
          try {
            await unloadModel(modelName);
          } catch (err) {
            if (!silent) {
              warnMsg(`Could not unload model ${modelName} after benchmark.`);
              if (err instanceof Error) warnMsg(err.message);
            }
          }
        }
      }
    }

    // Summary table if multiple models
    if (!silent && results.length > 1) {
      stepHeader("Summary");
      printSummaryTable(results);
    }

    if (failedModels.length > 0) {
      if (!silent) {
        errorMsg(
          `Benchmark finished with ${failedModels.length} failure(s): ${failedModels.join(", ")}`
        );
      }
      if (shouldSetExitCode) process.exitCode = 1;
    }

    // Share prompt (interactive) for results not yet uploaded (i.e. --share was not passed)
    if (!canShareResults) {
      if (!silent && options.share === true) {
        warnMsg("Sharing is not available in performance-only mode. Run a full benchmark to upload results.");
      }
    } else if (!isLlamaCpp && !silent && results.length > 0 && options.share !== true && options.share !== false && !options.ciNoMenu) {
      for (const result of results) {
        let decision: "share" | "skip" = "skip";
        try {
          decision = await promptShare(result);
        } catch (err) {
          warnMsg("Could not open share prompt; skipping upload.");
          if (err instanceof Error) {
            warnMsg(err.message);
          }
          decision = "skip";
        }

        if (decision === "share") {
          let uploadPayload: BenchResult = result;
          let submitterEmail: string | undefined;

          try {
            const submitter = await resolveSubmitterForShare();
            if (submitter) {
              uploadPayload = {
                ...result,
                submitter: {
                  nickname: submitter.nickname,
                  emailHash: submitter.emailHash,
                },
              };
              submitterEmail = submitter.email;
            }
          } catch (err) {
            warnMsg("Could not collect benchmark profile; continuing without it.");
            if (err instanceof Error) {
              warnMsg(err.message);
            }
          }

          const uploadSpinner = createSpinner("Uploading result...");
          uploadSpinner.start();
          try {
            const uploaded = await uploadBenchResult(uploadPayload, { submitterEmail, skipRank: true });
            uploadSpinner.succeed(`${uploaded.alreadyShared ? "Already shared:" : "Shared!"} ${uploaded.url}`);
            if (uploaded.contactFailed) warnMsg("Result shared, but contact details could not be saved.");
            if (!uploaded.alreadyShared) await trackBenchShared({ model: result.model, verdict: result.fitness.verdict });
            openUrl(uploaded.url);
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Unknown error";
            uploadSpinner.fail(`Upload failed: ${msg}`);
          }
        }
      }
    }

    // JSON mode: output results as JSON to stdout
    if (silent) {
      console.log(JSON.stringify(results, null, 2));
    }

    // PostHog's shutdown() can hang, so the flush gets 2 s at most. The timer
    // stays referenced: with an unreferenced one and no client to flush, Node
    // exited before the caller could export the results.
    if (allowTelemetry) {
      let grace: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        flushTelemetry().catch(() => {}),
        new Promise<void>((resolve) => { grace = setTimeout(resolve, 2_000); }),
      ]);
      clearTimeout(grace);
    }

    return { results, failedModels, ...(localError ? { error: localError } : {}) };
  } finally {
    // Avoid leaking keep_alive preferences across separate CLI invocations/tests.
    setRuntimeKeepAlive(undefined);
  }
}
