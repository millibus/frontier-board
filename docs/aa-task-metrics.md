# AA task metrics and unified v5.0.2 primary-source snapshot

## Outcome and compatibility boundary

On **13 Dec 2026 UTC**, both the public Artificial Analysis models page (`https://artificialanalysis.ai/models`) and the intelligence methodology page (`https://artificialanalysis.ai/methodology/intelligence-benchmarking`) confirm **Intelligence Index v5.0.2** (incorporating Terminal-Bench 4.1 and FrontierCode-AA 2.0).[1][3]

The entire Frontier Board uses this single **13 Dec 2026 UTC v5.0.2** snapshot across default Board ranking, Index column, picks, effort charts, price-per-point, subscription reachability, and the task charts (`ch-tasktokens`, `ch-tasktime`, `ch-taskcost`, `ch-tasktotal`). Superseded v5.0.1 scores and task costs are archived separately in `BENCH.aaii501` (alongside `BENCH.aaii4` for v4.3.2) and never serve as fallbacks in current rankings, effort charts, prices-per-point, or subscriptions.

Task charts read `AA_TASK_SNAPSHOT` directly (**186 exact source variants** after removing the owner-excluded `GPT-6 Luna (Non-reasoning)` row). Picks and filters narrow the catalog by cited AA release; the effort selector narrows the settings within each release. Plot values never come from rounded board values.

Bars show individual settings or min–max ranges by release, ranked by maximum. Dots on a range mark published settings, not interpolated values. The optional Pareto line joins scatter points where a higher resource value improves on every lower value's Index score. Exact values are available below each chart.

The source data was observed at `2026-12-13T05:56:13.630299+00:00` (12 December in America/Los_Angeles). This is an observation timestamp, **not** the date AA ran each evaluation.

## Retrieval and evidence

`docs/aa-task-source-2026-12-13.json` is a selected-field extract of the public, hydrated models-page data, not an API response created by this project. It preserves the AA row UUID, row slug, release identity, full name, suffix/fallback strategy, explicit effort object when published, intelligence score, token/time/cost fields, and provider provenance. The raw export's SHA-256 is recorded in `sourceRawSha256` (`cd6ab7184d6954c61b9fff8ba3ec4a2bb339a8fc152164b0c46202e931d4e64c`).

Retrieval used the normal public models page in a real browser. The React `LanguageModelContext` had `allPageModels` containing **800** model variants; **187** had non-null `intelligenceIndex`. One owner-excluded row, `GPT-6 Luna (Non-reasoning)` (`gpt-6-luna-non-reasoning`), was removed, leaving **186 exact source variants** across 101 release slugs (including all six `GPT-6.3 Astra` settings: `low`, `medium`, `high`, `xhigh`, `max`, `persistent`). Missing measures remain `null`. No login, API key, paid API, Firecrawl, or remote write was used.

Every captured non-null `intelligenceIndexCostPerTask.evaluations` breakdown uses `terminalbench-4-1` and never `terminalbench-4-0`.

For a refresh, export `allPageModels` from the normal, loaded public page, retain nulls and exact source identifiers, confirm both the models page and methodology page versions, and record a separately dated source extract. Do not obtain token counts by reversing a rounded price/cost tuple, and never silently update only a version label.

### Published coverage in this extract (`2026-12-13` UTC)

| Measure | Published | Missing | Zero-valued | Positive values plotted |
| --- | ---: | ---: | ---: | ---: |
| Output tokens/task | 184 | 2 | 0 | 184 |
| Time/task | 164 | 22 | 0 | 164 |
| Total Index cost (USD) | 166 | 20 | 4 | 162 |
| Weighted cost/task (USD) | 166 | 20 | 4 | 162 |

Four published total costs are zero (`Command A+`, `K2 Horizon 375B A23B`, `MiniCPM5-15B-A2.5B`, `North Mini Code`). Bars, linear plots and exact tables retain reported zeros. Log plots exclude them and report the count. Missing values never become zeros.

## Units, methodology and limits

- **Output tokens/task:** `intelligenceIndexOutputTokensPerTask` contains `answer`, `reasoning`, and their `output` sum. AA describes this as a weighted average per Intelligence Index task.[1] This is not total input-plus-output usage and is not claimed as native billable tokens.[2][4]
- **Time/task:** AA describes this as output tokens divided by end-to-end output speed, using the model's own endpoint or a provider median.[1] The published source field is seconds; the chart's only arithmetic is seconds / 60. This is a source-derived inference estimate, distinct from time to first answer token.[1][2]
- **Total cost:** `intelligenceIndexCost.total`, in USD for AA's evaluation run, with input/cache and output component costs. Not a procurement quote and not derived from weighted cost/task.[1][3]
- **Weighted cost/task:** `intelligenceIndexCostPerTask.cost.total`, preserved in the exact-value table and used for board `costTask` and `EFFORT` on mapped models (with `K2 Horizon 375B A23B`'s unverified free-tier zero omitted on the board).[2][3]
- **Effort identity:** source rows remain separate even if they share a release. Explicit effort slugs (`low`, `medium`, `high`, `xhigh`, `max`, `persistent`) are used when present. Source-labelled non-reasoning variants get `none`; otherwise a missing effort is shown as “Not specified by AA” (and never invented in `EFFORT`, e.g., `Inkling Small`'s unlabelled default row). Full suffixes such as “Default Fallback” remain in the exact table, tooltips, and provenance notes.
- **Historical snapshots:** `docs/aa-task-source-2026-11-30.json` is retained in `docs/` for historical auditability alongside `docs/aa-v5-0-2-migration-2026-12-13.md`.

## Validation and local checks

`check-data.mjs` calls `checkAATasks()` from `scripts/check-aa-tasks.mjs`, enforcing:
- byte-for-byte parity between embedded `AA_TASK_SNAPSHOT` and `docs/aa-task-source-2026-12-13.json`;
- explicit `indexVersion === "5.0.2"` and `boardIndexVersion === "5.0.2"` and `2026-12-13T` observation timestamp;
- UUID/slug/effort identity, owner-excluded Luna non-reasoning row, finite nonnegative values, token/cost/weighted-eval sums, and `terminalbench-4-1` suite;
- exact parity between every AA-scored board model's `MODELS.s.aaii`, `MODELS.s.costTask`, and `EFFORT` rows and `AA_TASK_SNAPSHOT`, with `BENCH.aaii501` archived and legacy split columns removed.

Run:

```sh
node scripts/check-data.mjs
node scripts/check-aa-tasks.mjs
CHROMIUM_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node scripts/smoke.mjs
CHROMIUM_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node scripts/test-aa-tasks.mjs
```

## Sources

[1] https://artificialanalysis.ai/models
[2] https://artificialanalysis.ai/methodology
[3] https://artificialanalysis.ai/methodology/intelligence-benchmarking
[4] https://artificialanalysis.ai/methodology/performance-benchmarking
