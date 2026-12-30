# Offline Score v1 calculation

[Back to the CLI](../README.md) · [Calculation](../src/scoring/score-v1.ts) · [Synthetic campaign](../tests/score-v1.test.ts)

This module evaluates an in-memory snapshot. It has no upload, ranking or publication path. No real reference utility has been calibrated. Do not convert a legacy score out of 100 or use a short document pilot as an edition.

## Reproduce the synthetic example

From a checkout with development dependencies installed, run `npm test -- tests/score-v1.test.ts`. Four synthetic hosts run two sessions of four tasks with two repetitions each. All successful responses take 10 seconds, equal to the comfort time. Each earns 0.5. With a synthetic reference utility of 0.4, the provisional score is 1,250. If every code task fails, its 20% weight still counts in the denominator. Utility falls to 0.4 and the score to 1,000.

## Calculation contract

1. Freeze a `ScoreManifest` before collecting results. The edition identifier is `metrillm-score-1`. Record the exact triplet, the protocol, profile, corpus and validator SHA-256 digests, the ordered task roster, usage weights, session and repetition counts, private host codes and the reference. Set the reference to null for an uncalibrated diagnostic. The three required usages are documents, tools and code. IDs must be unique within their roster.
2. Generate `tripletKey(identity)` and `campaignKey(manifest)` with the same versioned module. The canonical representation uses strict schema field order, JSON serialization and UTF-8. List order is significant. Supply canonical registry values, never aliases, paths or serial numbers. Each attempt binds to the frozen manifest digest. Use one-based session and repetition numbers.
3. For each task set comfort time B, scoring deadline D and technical stop H in milliseconds, with 0 < B < D < H. Record monotonic elapsed time through the end of the answer. A correct answer at or before D earns B / (B + elapsed). A complete correct answer after D through H is late and earns zero. An incorrect, failed or truncated response earns zero. A timeout at H earns zero with unknown correctness. Only unknown observations and collection faults may omit a missing duration. Both block the series. Inputs inconsistent with H are rejected.
4. Call `scoreCampaign(manifest, attempts, controls)` with the full ledger. The calculator averages repetitions per task, then tasks per usage, applies usage weights, averages sessions per host and takes the median of hosts. It rounds only the final 1,000 × utility / reference utility to the nearest integer, halves up. Usage weights are normalized only within one machine epsilon of a unit sum. Compensated means limit floating-point drift. A distance from a half-point of at most eight machine epsilons times the scaled score counts as a tie. The manifest rejects references below 1,000 × 8 × Number.EPSILON / 1e-9 so this tolerance stays within 1e-9 points even for a perfect result. The result remains provisional even if every host completed the suite.

## Trust boundary

The caller must validate artifact provenance, independent machines, measured profiles and stop reasons, private registry IDs and consent. The scorer cannot authenticate statements about hardware, fault cause or answer correctness. Reject any manifest outside the frozen registry before calling it. Retain the immutable raw ledger separately. The module checks a single snapshot, without cross-call persistence, import transactions or database access.

An identical slot replay counts once. A divergent replay or an unplanned attempt is invalid. Missing slots, unknown results and collection failures block scoring. Only the controller can authorize a replacement after documenting an independent instrumentation failure in series 1. Pass the affected host and incident ID in `controls.retries` and retain the original attempts. Series 2 must cover that host's entire schedule. A second fault blocks scoring. Never accept control decisions from the submitting client. Pass withdrawals in `controls.withdrawn` or set `controls.suspended` to suppress scores, including those affected by an invalid reference. Removing previously served scores and caches remains the responsibility of the publishing service.
