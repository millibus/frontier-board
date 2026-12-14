# Frontier Board implementation plan


**Goal:** Pick models once and compare them without sorting through long explanations or a strip of chart tabs.

**Architecture:** Keep the existing single-file dashboard and public links. Let explicit picks drive comparisons, with filters controlling discovery otherwise. Build each visual change in an isolated copy of the same working tree snapshot and integrate non-overlapping patches only.

**Tech stack:** HTML, CSS, plain JavaScript, SVG; existing Node and Playwright checks.

## 1. Capture regressions — scripts/smoke.mjs
Reproduce the old five-item navigation, independent comparison sets, chart reset after reload, and rounded context grouping. Add browser assertions for the replacement controls, keyboard access, preservation of the selected pair and exact context groups. Retain all chart exports and subscription tests. Run against the starting page to establish failures.

## 2. Navigation and chart layout — index.html
Keep Overview, Compare, Subscriptions, Benchmarks in that order. Link Sources in the footer; retain deep links and keyboard navigation. Replace the scrolling strip with a native grouped picker. Retain chart options, themes and PNG export. Collapse repetitive supporting text, including subscription limits, without removing access. Check 320px to desktop widths.

## 3. Comparison state — index.html
Use the same explicit model set on Overview and Compare. Keep search for discovery; charts without picks should respect the visible filters. Use exact mappings for task variants and identify unavailable measurements. Validate incoming URL fields against known models/axes; preserve selected comparisons, metrics and axes on reload. Group context by exact capacity, not formatted strings. Check both pricing modes, empty results, comparison clears and old URLs.

## 4. Benchmarks — index.html
Show an interactive heatmap of measured scores with direction-aware shading, exact values, provenance and missing scores. Support sorting, switching groups and opening a single ranking. Retain full rankings, coverage and archive. Check keyboard access, table scrolling, and dark mode.

## 5. Integration and review
Record the changes in the feature history. Preserve the source data and Qwen reference. Run `node scripts/check-data.mjs`, `node scripts/smoke.mjs`, `node scripts/test-aa-tasks.mjs` and `git diff --check`. Require no errors, all 15 chart exports in both themes, exact agreement with the AA task snapshot, no page overflow and desktop/phone screenshots.
