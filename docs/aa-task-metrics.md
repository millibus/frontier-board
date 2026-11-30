# AA task metrics: isolated primary-source snapshot

## Outcome and compatibility boundary

The implementation deliberately does **not** append task metrics to `EFFORT`, `MODELS.s`, or `PRICES`. The board describes AA Intelligence Index v5.0.1; the live AA models page identifies v5.0.2 and includes Terminal-Bench 4.1, while the intelligence methodology page still identifies v5.0.1 and Terminal-Bench 4.0.[1][3] Matching rounded scores do not prove snapshot compatibility. The three new charts therefore use their own intelligence scores and explicit v5.0.2 labels, date, and effort filters. No score, speed, price or effort tuple is borrowed from the board.

The source data was observed at `2026-11-30T04:35:29.334153+00:00` (29 November in America/Los_Angeles). This is an observation timestamp, **not** the date AA ran each evaluation. Top-level `ASOF` and `CHANGELOG` were intentionally left for the parent integrator.

## Retrieval and evidence

`docs/aa-task-source-2026-11-30.json` is a selected-field extract of the public, hydrated models-page data, not an API response created by this project. It preserves the AA row UUID, row slug, release identity, full name, suffix/fallback strategy, explicit effort object when published, intelligence score, token/time/cost fields, and provider provenance. The source export's SHA-256 is recorded in `sourceRawSha256`.

Retrieval used the normal public models page in a real browser. The React `LanguageModelContext` had `allPageModels` / `filteredPageModels` arrays containing 769 model variants; 159 had non-null `intelligenceIndex`. One owner-excluded row, `GPT-6 Luna (Non-reasoning)`, was removed, leaving **158 exact source variants**. This is wider than the board's model roster and intentionally does not map or rename source identities. Missing measures remain `null`. No login, API key, paid API, Firecrawl, or remote write was used.

The public source's chart wrappers were also inspected (chunks `2rmthamz4taqd.js`, `0o_ane1sf_pv-.js`, `1vspodvl3yjme.js`). They map `intelligenceIndex` and each task measure from the **same row**. The time chart divides `intelligenceIndexTimePerTask` by 60; output-token charts read `intelligenceIndexOutputTokensPerTask.output`; total cost reads `intelligenceIndexCost.total`.[1] The existing page HTML's published v5.0.2 label and the cost-per-task breakdowns' `terminalbench-4-1` evaluation provide additional suite evidence. Every captured non-null cost-per-task evaluation breakdown uses that suite identifier.

For a refresh, export `allPageModels` from the normal, loaded public page, retain nulls and exact source identifiers, and record the observed page version before selecting fields. Do not obtain token counts by reversing a rounded price/cost tuple. A change of source version requires a new compatibility review and a separately dated source extract; do not silently update only the version label.

### Published coverage in this extract

| Measure | Published | Missing | Positive values plotted |
| --- | ---: | ---: | ---: |
| Output tokens/task | 156 | 2 | 156 |
| Time/task | 140 | 18 | 140 |
| Total Index cost (USD) | 141 | 17 | 138 |

Three published total costs are zero. They are retained exactly in the data/table, but cannot be plotted on a logarithmic horizontal axis. Each chart states the missing and zero-valued counts. No epsilon or nonzero substitute is invented.

## Units, methodology and limits

- **Output tokens/task:** `intelligenceIndexOutputTokensPerTask` contains `answer`, `reasoning`, and their `output` sum. AA describes this as a weighted average per Intelligence Index task.[1] This is not total input-plus-output usage. The examined public text does not explicitly specify the tokenizer of this particular per-task field. AA separately distinguishes standardized performance tokens from provider-native evaluation tokens, so the UI does **not** claim these numbers are native billable tokens.[2][4]
- **Time/task:** AA describes this as output tokens divided by end-to-end output speed, using the model's own endpoint or a provider median.[1] The published source field is seconds; the chart's only arithmetic is seconds / 60. This is a source-derived inference estimate, not an observed agent task's complete wall-clock latency. It is distinct from time to first answer token; the board's rounded speed and latency fields are never used.[1][2]
- **Total cost:** the chart uses AA's published `intelligenceIndexCost.total`, in USD for the source-defined Index evaluation run, with input/cache and output component costs. It is **not** cost per task multiplied by an assumed task count, not an equal-task-count production estimate, and not a made-up fixed-token workload. The exact per-row task/repeat count is not published in this data, and coverage may differ. It should not be read as a procurement quote.[1][3]
- **Weighted cost/task:** separately preserved as `intelligenceIndexCostPerTask.cost.total` and shown in the exact-value table. AA defines cost/task using evaluation weights and actual input/cached/output consumption, with first-party prices or provider medians; token usage and representative cache-hit measurements affect costs.[2][3] Raw run total and weighted average are different measures and need not imply a common denominator.
- **Effort identity:** source rows remain separate even if they share a release. Explicit effort slugs are used when present. Source-labelled non-reasoning variants get the `none` filter; otherwise a missing effort is shown as “Not specified by AA,” never inferred from an apparently similar model. Full suffixes such as “Default Fallback” remain in the exact table and tooltips.
- **Date/version conflict:** v5.0.2 on the models page versus v5.0.1 in methodology is recorded, not resolved by assumption. The models-page snapshot supplies both axes. Earlier board scores remain untouched.[1][3]

## Integration surface

- Existing chart markup discovery registers `ch-tasktokens`, `ch-tasktime`, `ch-tasktotal` as ordinary chart cards; jump/deep links work without a separate picker/layout redesign.
- Hosts are `c-tasktokens`, `c-tasktime`, `c-tasktotal`. `renderAATasks()` is appended to `renderCharts()`; rendering uses the existing `scatterSvg` and theme tokens.
- Each chart has its own effort selector. Board filters and shared v5.0.1 comparison controls are expressly out of scope for these independent plots.
- Total cost is API-lens-only; its deep link selects that lens through the existing navigation machinery.
- `AA_TASK_SNAPSHOT` is self-contained in `index.html`, keeping the served page standalone. The checked-in JSON is audit evidence/dev validation only; the page does not fetch it.

## Validation and local checks

`check-data.mjs` now calls `checkAATasks()` from `scripts/check-aa-tasks.mjs`. It enforces exact parity between the embedded snapshot and source extract, UUID/slug/effort identity, explicit versions/date, exclusions/counts, finite nonnegative values, token and cost component sums, weighted evaluation cost sums, and the captured Terminal-Bench 4.1 suite identifier.

Run:

```sh
node scripts/check-data.mjs
node scripts/check-aa-tasks.mjs
CHROMIUM_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node scripts/smoke.mjs
CHROMIUM_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node scripts/test-aa-tasks.mjs
```

The task-specific browser test verifies every plotted pair against the extract, effort filtering, null/zero accounting, exact table coverage, version isolation even after mutating all board scores/prices/speeds, deep links, phone fit, and both themes. Nine corruption regressions must be rejected. CI runs this test after the existing smoke test. Install only `playwright-core` if needed; do not download a browser with Playwright.

## Sources

[1] https://artificialanalysis.ai/models
[2] https://artificialanalysis.ai/methodology
[3] https://artificialanalysis.ai/methodology/intelligence-benchmarking
[4] https://artificialanalysis.ai/methodology/performance-benchmarking
