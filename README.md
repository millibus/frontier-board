# Frontier Board

Frontier Board — single-page LLM board built around subscriptions: what each monthly plan costs, which models it includes, and which model and effort level is worth running on it, next to the benchmarks themselves (AA Intelligence Index, effort levels, SWE-bench/Terminal-Bench/DeepSWE, Arena, ARC-AGI, HLE). A Pricing switch shows per-token API prices instead. Live: https://millibus.github.io/frontier-board/. Data lives in the BENCH, MODELS, EFFORT, PRICES, PLAN_FAMILIES, PLANS and CHANGELOG blocks in index.html; each score is [value, quality, optional source note] with quality ind/ven/unv.

## Views

- **Overview** — sort the rankings, switch pricing and check models to compare across searches.
- **Compare** — picks follow you across charts and into Benchmarks. Clear them to use filters. Effort charts start with a preset; task charts start with the full AA snapshot. In **Task workload**, switch between scatterplots and bars, group settings by model or rank them individually. Choose API pricing for weighted cost per task and total evaluation cost.
- **Subscriptions** — find the highest measured Index per product within a budget, or compare up to four tiers from All plans.
- **Benchmarks** — explore the heatmap or switch to individual rankings. Sources and change history remain accessible outside the primary navigation.

Links preserve model picks, comparison metrics and chart axes. Context groups use exact token capacities, not rounded labels.

## Checks

`node scripts/check-data.mjs` validates the data blocks (no dependencies). `node scripts/smoke.mjs` exercises the interface in headless Chromium. `node scripts/test-aa-tasks.mjs` checks the AA snapshot and chart values against the source. The browser tests use playwright-core. All three run in GitHub Actions on every pull request and push to `main` (`.github/workflows/checks.yml`). The site does not load these scripts.

The smoke test also exercises the chart selector, shared comparison URLs, independent **Reset models** / **Reset view** controls, mobile model sheet, and native PNG export for every chart in both themes. It uses an existing Chrome installation; never run `playwright install`. Set `CHROMIUM_PATH` if needed. To save desktop/phone light/dark review screenshots and sample PNG downloads locally:

```sh
SCREENSHOT_DIR=.artifacts/chart-review node scripts/smoke.mjs
```

`.artifacts/` is ignored by Git. PNG downloads use the active chart, preserve the current theme, and include the chart's HTML legends and numbered model keys without loading a screenshot library.

## Data sources

Benchmark results belong to the organisations that publish them: Artificial Analysis, Arena, ARC Prize, Vals AI, Scale AI, Snorkel AI, OpenRouter, METR, MathArena, Sierra (τ-bench), the OSWorld authors, Steel, the SWE-bench team, and Håvard Tveit Ihle (WeirdML), plus model vendors' own comparison tables, which are marked vendor-run. **Sources** in the footer links to each benchmark's primary source and to vendor pricing and help pages. Vendor-run rows come from the model maker's own announcement or from a competitor's comparison table. Subscription prices, plan contents and limits are vendor-reported. This project is not affiliated with any of them.

© 2026 millibus. All rights reserved.
