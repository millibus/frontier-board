# Frontier Board — agent instructions

The full project rules are in `CLAUDE.md`. Read it before reviewing or editing anything. This file restates what a reviewer must check, so Codex applies the same rules.

Everything the site serves is in `index.html` (HTML, CSS, JS and the data blocks `ASOF`, `BENCH`, `MODELS`, `EFFORT`, `PRICES`, `PLAN_ASOF`, `PLAN_FAMILIES`, `PLANS`, `CHANGELOG`, `CAVEATS`). There is no build step and there are no dependencies. `scripts/` holds dev-only checks.

A bare URL opens the Frontier Workbench chart workspace on cost versus intelligence by effort: the top 3 cross-family leaders are spotlighted in distinct accent colors with direct non-overlapping pills (no horizontal leader lines) over a muted gray ghost field of the remaining selected models, with an Effort Dial scrubber, a monthly plan Budget Curtain, and an interactive A↔B delta caliper receipt. The Models rail starts with the top 12 frontier models by Index (with inline effort-span barbells and plan badges), and selections are shared across charts through the URL. Table, Plans and Benchmarks remain in the header. Sources and methodology are in the footer.

## Review guidelines

Flag these as P1 (they break the board's sourcing rules or the page):
- A number taken from, or a source naming, an aggregator site: llm-stats, benchlm, modelcap, benchgecko, neosignal or localaimaster. This applies to prose as well as score tuples.
- A vendor-reported score (launch posts, model cards, a competitor's comparison table, context windows from provider docs, a blended price the board computes from list prices) not marked `ven`.
- A score that is estimated or guessed. A missing score must be omitted.
- A new benchmark id used without a `BENCH` entry and a `BENCH_ORDER` entry.
- An `EFFORT` first row that doesn't match the model's `aaii` and `costTask`, or names that don't match across `MODELS`, `EFFORT` and `PRICES`.
- Subscription data (`PLAN_FAMILIES`, `PLANS`) taken from anywhere but the vendor's own pricing, help or docs pages, or a plan's usage figure `x`, effort list or limit that the vendor does not publish and the PR estimated or derived from another tier.
- A plan that lists a model no vendor page names for it, or a launch promotion counted as part of a plan.
- A data change without a `CHANGELOG` entry, or `ASOF` not equal to the newest `CHANGELOG` date.
- A JavaScript error, a broken tab, or a change that drops `<!doctype html>`, the charset or viewport meta, the `<title>`, the light/dark theme tokens, the footer's source credits, or the copyright line `© 2026 millibus. All rights reserved.`
- Deleting `.nojekyll`, or adding a LICENSE file.
- Committing `node_modules/`, a `package-lock.json`, or a workflow step that runs `playwright install` or builds/deploys the site.

Flag these as P2:
- A touched column whose `BENCH.asof` wasn't bumped to the date of its newest data, or a model released after its column's `asof`.
- A model note, `BENCH` description, warning or caveat that quotes a number the data no longer has, or claims a figure the model has no tuple for.
- Wording that ages: ranks ("second on WebDev"), "today", "newest", "N days old", promo deadlines.
- A `ctx` value not marked `ven`.
- A plan change without `PLAN_ASOF` bumped to the day the vendor pages were read, or a plan listed that is sold only in another currency, closed to new customers or out of stock, or names no model on the board.
- A `none` (non-reasoning) row added back to GPT-6 Luna's `EFFORT` data; the owner asked for it off the board.
- A model deleted to shorten the list, or `tier` set to `"archive"` in the data. The Archive is computed on load (models in `BOARD_PINS`, including Qwen4 35B A3B, the top 30 on the Index, any model a listed plan includes, the 10 best open-weights models, and anything released in the 30 days up to `ASOF` stay in view); a change to that rule needs a `feature` changelog entry and the matching change in `CLAUDE.md`.
- A new independent evaluator supplying scores without being added to the footer list and the README.

Don't flag:
- Numbers that differ from your own memory of a benchmark. The board records what its cited source published on the stated date; flag only if the PR's own source link contradicts the value.
- Minified or dense style in `index.html` that matches the surrounding code.

## Verifying

```
node scripts/check-data.mjs    # data consistency, no dependencies
node scripts/smoke.mjs         # chart workspace, Table, Plans, Benchmarks, Sources, pricing and exports
node scripts/test-aa-tasks.mjs # AA snapshot integrity and chart source parity
```

All three must pass, and the `checks` GitHub Actions workflow runs them on every PR. The browser checks need playwright-core and Chromium; set `CHROMIUM_PATH` to the installed browser. Never run `playwright install`.
