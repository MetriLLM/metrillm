# Historical benchmark erratum and exercise inventory

30 December 2026 · [CLI guide](../README.md) · Prompt pack 0.1.0 at revision 5b57830

**Reasoning item 43 has the wrong answer key.** Bob is third, but the historical runner credits Alice. Item 14 has no consistent choice. The Chinese desert question credits the Sahara without limiting the question to hot deserts. These issues can affect the quality and global scores. The table below also flags ambiguous prompts and validators that accept invalid answers.

The historical scale is relative to the host. A correct answer after 30 seconds (90 seconds for code) earns no credit in the effective quality score. The terminal shows that on-time percentage and the count of correct responses, including late ones. In exported data, the raw coding percentage weights easy, medium and hard tasks by 1, 2 and 3. The [effective score](../src/scoring/quality-scorer.ts) counts each task equally within its category. These percentages can differ even without delays.

Original scores, verdict fields and saved exports keep their original meaning. Use the measurements to diagnose a specific run. The old scale cannot establish a winner across hardware or engines. This notice does not regrade any run.

## Review status

All 190 entries below map to the numeric ID in the linked source file. Each action is a proposal for a future edition. **Review** means that the item remains a candidate for a diagnostic exercise. **Clarify** requires a more precise contract. **Correct** requires a key or validator change. **Retire** excludes the item as written. No entry has two independent approvals.

Before admitting an item, record its provenance, rights, language, difficulty, expected answer, accepted alternatives, failure cases and two independent judgments. Resolve disagreements before freezing the suite. Keep these public exercises out of any unseen confirmation set.

## Reproducing the validator findings

At the revision above, call the exported validators in the linked runners with the example response and the corresponding dataset entry. The instruction examples I3, I4, I17 and I19 each returned true. For S4, the nested response below also returned true. L15 returned false for 南极洲 and true for 撒哈拉. The geographical distinction is described by the [British Antarctic Survey](https://www.bas.ac.uk/blogpost/isolation-stories-from-antarctica/).

```json
{"user":{"name":1,"email":2},"preferences":{"theme":3,"language":4}}
```

## Reasoning

[50 items](../src/datasets/reasoning.json) · [Runner](../src/benchmarks/reasoning.ts)

Re-derive each answer and check that exactly one choice follows.

| ID | Historical key or check | Proposed action |
|---|---|---|
| R1 | logic · B | Review |
| R2 | pattern · C | Review |
| R3 | quantitative · B | Review |
| R4 | computing · C | Review |
| R5 | logic · D | Review |
| R6 | computing · C | Review |
| R7 | probability · C | Review |
| R8 | logic · A | Review |
| R9 | quantitative · B | Review |
| R10 | quantitative · C | Review |
| R11 | ordering · D | Review |
| R12 | quantitative · A | Review |
| R13 | geometry · C | Review |
| R14 | logic · B | Retire — A = B and B = ¬A cannot both hold. No listed choice describes the contradiction. |
| R15 | computing · A | Clarify — Specify a finite, nonempty graph for the source-vertex claim. |
| R16 | quantitative · D | Review |
| R17 | number_theory · B | Review |
| R18 | logic · B | Review |
| R19 | quantitative · A | Review |
| R20 | computing · C | Review |
| R21 | ordering · D | Review |
| R22 | quantitative · C | Review |
| R23 | number_theory · B | Review |
| R24 | logic · D | Review |
| R25 | set_theory · A | Review |
| R26 | computing · D | Review |
| R27 | computing · C | Review |
| R28 | quantitative · B | Review |
| R29 | geometry · D | Review |
| R30 | probability · B | Review |
| R31 | logic · C | Review |
| R32 | pattern · B | Review |
| R33 | computing · C | Review |
| R34 | logic · D | Review |
| R35 | computing · D | Review |
| R36 | combinatorics · A | Review |
| R37 | set_theory · C | Review |
| R38 | quantitative · B | Review |
| R39 | algebra · C | Review |
| R40 | logic · A | Review |
| R41 | logic-negation · B | Review |
| R42 | logic-negation · A | Review |
| R43 | multi-step · A | Correct — Descending order is Eve, Alice, Bob, David, Carol. The third is Bob (B). The key credits Alice (A). |
| R44 | multi-step · C | Clarify — Count only the eight listed games. A, B and C each won twice. A full round robin would need two more outcomes. |
| R45 | multi-step · C | Review |
| R46 | analogy · B | Review |
| R47 | analogy · B | Review |
| R48 | paradox · C | Review |
| R49 | probabilistic · B | Review |
| R50 | probabilistic · A | Review |

## Coding

[35 items](../src/datasets/coding.json) · [Runner](../src/benchmarks/coding.ts)

Run a reviewed reference implementation and check edge cases against the written contract.

| ID | Historical key or check | Proposed action |
|---|---|---|
| C1 | groupByFirstLetter · medium · 6 tests | Review |
| C2 | runLengthEncode · medium · 6 tests | Review |
| C3 | deepFlatten · medium · 6 tests | Review |
| C4 | permutations · medium · 6 tests | Review |
| C5 | romanToInt · medium · 6 tests | Review |
| C6 | firstUniqCharIndex · easy · 6 tests | Review |
| C7 | removeDuplicates · easy · 6 tests | Review |
| C8 | countVowels · easy · 6 tests | Review |
| C9 | flatten · easy · 6 tests | Review |
| C10 | toTitleCase · easy · 6 tests | Review |
| C11 | isPrime · easy · 6 tests | Review |
| C12 | intersection · easy · 6 tests | Review |
| C13 | groupBy · medium · 4 tests | Review |
| C14 | toRoman · medium · 6 tests | Review |
| C15 | binarySearch · medium · 6 tests | Review |
| C16 | longestCommonPrefix · medium · 6 tests | Review |
| C17 | isValidBrackets · medium · 6 tests | Review |
| C18 | mergeIntervals · hard · 6 tests | Review |
| C19 | topKFrequent · hard · 6 tests | Review |
| C20 | coinChangeMin · hard · 6 tests | Review |
| C21 | editDistance · hard · 6 tests | Review |
| C22 | simplifyPath · hard · 6 tests | Review |
| C23 | spiralOrder · hard · 6 tests | Review |
| C24 | longestIncreasingSubsequence · hard · 6 tests | Review |
| C25 | evalRPN · medium · 6 tests | Review |
| C26 | shortestPath · hard · 6 tests | Review |
| C27 | hasCycle · hard · 6 tests | Review |
| C28 | isValidBST · hard · 6 tests | Review |
| C29 | isValidSudoku · hard · 6 tests | Review |
| C30 | maxSubarraySum · medium · 6 tests | Clarify — The test for [2,3] with k = 3 requires −1. Specify the result when no window fits. |
| C31 | autocomplete · hard · 6 tests | Review |
| C32 | mergeKSorted · hard · 6 tests | Review |
| C33 | longestCommonSubsequence · hard · 6 tests | Review |
| C34 | calculate · hard · 6 tests | Review |
| C35 | isMatch · hard · 6 tests | Review |

## Instruction following

[20 items](../src/datasets/instruction-following.json) · [Runner](../src/benchmarks/instruction-following.ts)

Test valid variations and invalid content that meets the requested format.

| ID | Historical key or check | Proposed action |
|---|---|---|
| I1 | numberedList | Review |
| I2 | sentenceCount | Review |
| I3 | commaSeparated | Correct — The validator accepts 1,2,3,4,5 as countries. Check country names and distinctness. |
| I4 | wordCount | Correct — The validator accepts banana as a sky color. Specify conditions and accepted colors. |
| I5 | paragraphCount | Review |
| I6 | forbiddenWords | Review |
| I7 | forbiddenLetters | Review |
| I8 | forbiddenWords | Review |
| I9 | forbiddenPattern | Review |
| I10 | forbiddenWords | Review |
| I11 | prosConsStructure | Review |
| I12 | startEnd | Review |
| I13 | allQuestions | Review |
| I14 | answerFormat | Review |
| I15 | dashList | Review |
| I16 | fruitStartLength | Review |
| I17 | wordLength | Correct — The validator accepts book as a rhyme for light. Require a verified rhyme set. |
| I18 | wordCount | Review |
| I19 | listCount | Correct — The validator accepts 1,2,3 as programming languages. Check names and dates. |
| I20 | planetOrder | Review |

## Structured output

[15 items](../src/datasets/structured-output.json) · [Runner](../src/benchmarks/structured-output.ts)

Test wrong types, extra text, missing fields and misleading lookalikes. Only S1–S10 request JSON.

| ID | Historical key or check | Proposed action |
|---|---|---|
| S1 | jsonKeys | Review |
| S2 | jsonArray | Review |
| S3 | jsonKeys | Review |
| S4 | jsonNested | Correct — The validator accepts four numbers instead of the four required strings. Check types at each path. |
| S5 | jsonNumberArray | Review |
| S6 | jsonSchema | Review |
| S7 | jsonToolCall | Clarify — This only validates the shape and arguments of a single JSON response. Test tool execution separately. |
| S8 | jsonApiResponse | Review |
| S9 | jsonArray | Review |
| S10 | jsonEvent | Review |
| S11 | keyValueLines | Review |
| S12 | csvFormat | Review |
| S13 | markdownTable | Review |
| S14 | numberedDefinitions | Review |
| S15 | htmlList | Review |

## Math

[50 items](../src/datasets/math.json) · [Runner](../src/benchmarks/math.ts)

All 50 stored targets matched a separate arithmetic calculation within their stated precision. Audit extraction and tolerances independently.

| ID | Historical key or check | Proposed action |
|---|---|---|
| M1 | 324 | Review |
| M2 | 1.5833333333 ± 0.001 | Review |
| M3 | 180 | Review |
| M4 | 550 | Review |
| M5 | -5 | Review |
| M6 | 91 | Review |
| M7 | 87.2 ± 0.001 | Review |
| M8 | 30 | Review |
| M9 | 0.0769230769 ± 0.001 | Review |
| M10 | 5 | Review |
| M11 | 14.4222051019 ± 0.001 | Review |
| M12 | 20 | Review |
| M13 | 22 | Review |
| M14 | 9 | Review |
| M15 | 93 | Review |
| M16 | 5 | Review |
| M17 | 36 | Review |
| M18 | 282.6 ± 0.001 | Review |
| M19 | 15 | Review |
| M20 | 21 | Review |
| M21 | 62 | Review |
| M22 | 5 | Review |
| M23 | 0.0004 ± 0.0001 | Review |
| M24 | 80 | Review |
| M25 | 16 | Review |
| M26 | 21600 | Review |
| M27 | 10 | Review |
| M28 | 120 | Review |
| M29 | -8 | Review |
| M30 | 72 | Review |
| M31 | 60 | Review |
| M32 | 0.8 ± 0.001 | Review |
| M33 | 1259.712 ± 0.01 | Review |
| M34 | 51 | Review |
| M35 | 11 | Review |
| M36 | 225 | Review |
| M37 | 140 | Review |
| M38 | 62.8 ± 0.01 | Review |
| M39 | 52020 | Review |
| M40 | 4.8 ± 0.001 | Review |
| M41 | 32 ± 0.01 | Review |
| M42 | 75 ± 0.01 | Review |
| M43 | 8 | Review |
| M44 | 5050 | Review |
| M45 | 39366 | Review |
| M46 | 0.5 ± 0.001 | Review |
| M47 | 2 | Review |
| M48 | 300 | Review |
| M49 | 26 | Review |
| M50 | 25 | Review |

## Multilingual

[20 items](../src/datasets/multilingual.json) · [Runner](../src/benchmarks/multilingual.ts)

Have fluent speakers review the prompt, accepted variants, contradictions, negation and answer format.

| ID | Historical key or check | Proposed action |
|---|---|---|
| L1 | fr · stringMatch | Review |
| L2 | fr · numberMatch | Review |
| L3 | fr · containsKeyword | Review |
| L4 | fr · numberMatch | Review |
| L5 | es · stringMatch | Review |
| L6 | es · numberMatch | Clarify — The key assumes seven continents. Specify the counting convention in Spanish. |
| L7 | es · containsKeyword | Review |
| L8 | es · numberMatch | Review |
| L9 | de · stringMatch | Review |
| L10 | de · numberMatch | Review |
| L11 | de · containsKeyword | Review |
| L12 | de · numberMatch | Review |
| L13 | zh · stringMatch | Review |
| L14 | zh · numberMatch | Review |
| L15 | zh · containsKeyword | Correct — The Chinese prompt asks for the largest desert. The validator rejects 南极洲 (Antarctica) and accepts 撒哈拉 (Sahara). Specify hot desert or change the key. |
| L16 | zh · numberMatch | Review |
| L17 | ja · stringMatch | Review |
| L18 | ja · numberMatch | Review |
| L19 | ja · containsKeyword | Review |
| L20 | ja · numberMatch | Review |
