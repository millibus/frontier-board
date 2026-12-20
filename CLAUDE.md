# Frontier Board

Single-page LLM board built around subscriptions: what a monthly plan costs, which models it includes, and how those models score. Published with GitHub Pages from `main` (root) at https://millibus.github.io/frontier-board/. Everything the site serves lives in `index.html` (HTML, CSS, JS, data). There is no build step and no dependencies. `.nojekyll` must stay. `scripts/` holds dev-only checks and `.github/workflows/checks.yml` runs them in CI; neither is loaded by the page.

A bare URL opens the Frontier Workbench chart workspace on cost versus intelligence by effort: the top 3 cross-family leaders are spotlighted in distinct accent colors with direct non-overlapping pills (no horizontal leader lines) over a muted gray ghost field of the remaining selected models, with an Effort Dial scrubber, a monthly plan Budget Curtain, and an interactive A↔B delta caliper receipt. The Models rail starts with the top 12 frontier models by Index (with inline effort-span barbells and plan badges), and selections are shared across charts through the URL. Table, Plans and Benchmarks remain in the header. Sources and methodology are in the footer.

## Data blocks (inside the `<script>` in index.html)

- `ASOF` / `ASOF_NOTE`: snapshot date shown in Sources. Bump on every update. `ASOF` must equal the newest `CHANGELOG` date. If an update only corrects text, say so in `ASOF_NOTE` ("Corrections only … data last refreshed …").
- `BENCH`: one entry per benchmark (label, source, url, `asof`, format, `hi` = higher is better, description, optional `warn`/`arch`). Add a `BENCH` entry before using a new benchmark id, and add the id to `BENCH_ORDER`.
  - `asof` is the date of the newest data in that column, not the date the column was created. Bump it whenever you add or change a row from a newer source, e.g. a vendor's launch table or a new Artificial Analysis run. Use `"D Mon YYYY"` (optionally followed by ` · note`), or `"Mon YYYY"` / `"Mon–Mon YYYY"` (read as the last day of the last month) when the day is unknown, or `"undated"` if the source publishes no date. Anything else, including an impossible day like `31 Sep`, fails the check.
  - When a column starts mixing several vendors' tables, change `src` to "Vendor comparison tables".
- `MODELS`: one entry per model: `name`, `prov`, `tier` (frontier/challenger/legacy), `open`, `rel` (YYYY-MM-DD), `note`, and `s`, the scores map.
  - The Archive is computed on load, not stored: a model stays in view while it is in `BOARD_PINS` (Qwen4 35B A3B), its Index score reaches the 30th-best on the board, a listed subscription includes it, its Index score reaches the 10th-best among open-weights models, or it was released in the 30 days up to `ASOF`. Everything else shows under an Archive tier chip that is off by default. Never delete a model to shorten the list, and don't set `tier` to `"archive"` by hand; the rule and its thresholds live in the `ARCHIVE` block in index.html, and a change to them needs a `feature` changelog entry and the same change here and in AGENTS.md.
- `EFFORT`: per-model reasoning-effort rows: `[level, index, cost per task, tok/s, TTFT s]`. The first row must match the model's `aaii` and `costTask`. Leave out GPT-6 Luna's non-reasoning (`none`) row even when Artificial Analysis publishes one; the owner asked for it off the board.
- `PRICES`: per-model `{in, out, cr, note}` in $ per 1M tokens.
- `PLAN_ASOF`, `PLAN_FAMILIES`, `PLANS`: the subscription data. All of it is vendor-reported: read it from the vendor's own pricing, help and docs pages, never from news or comparison sites, and bump `PLAN_ASOF` to the day the pages were read.
  - `PLAN_FAMILIES`: one entry per product line (Claude, ChatGPT, Google AI, …): `vendor`, `l` (label), `kind`, `url` (the vendor's pricing page), `surf` (where the plan works), `burn` (how usage is counted), `over` (what happens past the limit), and optionally `eff`, `xu`, `atList`.
    - `kind` is `flat` when usage comes as rate-limit windows or a vendor credit quota, `metered` when the fee buys a dollar allowance spent at per-token prices. Metered plans are drawn in grey and kept off the plan frontier. Set `atList` only when a metered plan bills the model maker's own list price; the page then states how many Index tasks the allowance covers.
    - `eff` lists the effort levels the plan's app or coding agent documents, using `EFF_ORDER` names. Leave it out when the vendor publishes none; the page then shows every measured level.
  - `PLANS`: one entry per tier: `id` (lower-case, hyphenated; it goes in the URL), `fam`, `name`, `usd` (monthly price on monthly billing, US list price), `models`, `lim`, `note`, and optionally `yr`, `x`, `eff`, `pin`.
    - `models` maps board model names to `""` or a short access note ("up to half the weekly limit"). A plan needs at least one board model. Include a model only when a vendor page names it for that plan; when two vendor pages disagree, follow one and say so in `note`.
    - `x` is the plan's usage in the family's `xu` unit ("× Pro", "credits a month", "$ of usage a month"). Enter it only when the vendor publishes the figure. Never derive it from another tier or estimate it.
    - `eff` overrides the family's selectable effort levels when vendor documentation gives this plan a different set.
    - `pin` is for a plan the vendor fixes to named effort levels. A model is then charted only at those levels, and not at all if they were never measured.
    - `lim` quotes the limits as published. Don't count launch promotions that widen a plan for a few days.
  - Don't list a plan that is sold only in another currency, is closed to new customers or out of stock, or names no model on the board. Say what was left out in the "What the plan list leaves out" caveat.
- `CHANGELOG`: newest first: `{d:"8 Oct 2026", items:[[tag, "text"], ...]}`, where tag is one of `add`, `data`, `rescale`, `move` (tier change) or `feature`.

Each score is `benchId: [value, quality, optional source note]`, where quality is:
- `ind`: independently run (Artificial Analysis, Arena, ARC Prize, Vals AI, Scale, OpenRouter, etc.)
- `ven`: reported by the model's vendor or in a competitor's comparison table. Always mark these `ven`. This includes:
  - context windows (`ctx`), which come from provider docs;
  - any blended `price` the board computes itself from vendor list prices (say so in the note).
- `unv`: found in one place with no upstream citation.

A missing score is omitted, never estimated or guessed.

## Notes and prose

Model notes, `BENCH` descriptions/warnings and `CAVEATS` go stale faster than the numbers.
- Every number in prose must match the tuples on the board. When a score changes, or Artificial Analysis rescales its index, grep the notes for the old number.
- Avoid wording that ages: ranks ("second on WebDev"), "today", "newest", "N days old", promo deadlines. Use dates and values instead.
- Don't claim a figure the model has no tuple for, e.g. an Index score for a model with no `aaii`.

## Updating the board

0. The page has two pricing lenses. Subscription is the default: the Table’s price column is the cheapest plan that includes each model and the API-price charts are hidden. API shows per-token prices as before. Elements marked `data-lens="api"` or `data-lens="sub"` show under that lens only.
1. Research new models and independent results: Artificial Analysis, Arena text and WebDev, ARC Prize, OpenRouter τ²-bench, plus vendor announcements (those are `ven`).
2. Never use numbers found only on aggregator sites: llm-stats, benchlm, modelcap, benchgecko, neosignal, localaimaster. This applies to prose (caveats, descriptions) as well as score tuples. Don't cite them at all.
3. Edit the data blocks in `index.html`, including each touched column's `BENCH.asof` and any notes the new numbers contradict.
4. Re-read the subscription pages when a vendor launches a model or changes its plans: update `PLANS`, the family's `burn`/`over` text and `PLAN_ASOF`, and add a new model to every plan that names it.
5. Add a `CHANGELOG` entry (also when nothing changed, as earlier entries do), and bump `ASOF` and `ASOF_NOTE`.
6. Verify before pushing (below).
7. Commit and push to `main`. Pages redeploys automatically.

## Merging a PR

When a change goes through a pull request, the Codex review bot reviews it automatically. Wait for that review to finish before merging: it reacts 👍 when it has no findings, or leaves review threads. Fix or answer each thread first. GitHub won't let the account that opened a PR approve it.

## Verifying

```
node scripts/check-data.mjs    # data consistency, no dependencies
node scripts/smoke.mjs         # chart workspace, Table, Plans, Benchmarks, Sources, pricing and exports
node scripts/test-aa-tasks.mjs # AA snapshot integrity and chart source parity
```

- `check-data.mjs` fails on:
  - malformed tuples, unknown ids, `BENCH_ORDER` gaps;
  - names that don't match across `MODELS`/`EFFORT`/`PRICES`, or an EFFORT first row that disagrees with the model's scores;
  - `ASOF` ≠ newest changelog date;
  - an unreadable `asof`, or a model released after its column's `asof`;
  - a note quoting an Index score the model doesn't have;
  - `ctx` not marked `ven`;
  - a plan with an unknown family or model, no model at all, a malformed id, price, `yr` or `x`, an effort level outside `EFF_ORDER`, a missing `lim`, or a model released after `PLAN_ASOF`; `PLAN_ASOF` later than `ASOF`;
  - any banned aggregator name;
  - a missing copyright line.

  It warns on speed claims in notes that differ from the measured speed.
- `smoke.mjs` uses the pre-installed playwright; do not run `playwright install`. It looks for `/opt/pw-browsers/chromium`, which doesn't exist on the shared box, so set `CHROMIUM_PATH` there: `CHROMIUM_PATH=/usr/bin/google-chrome node scripts/smoke.mjs`. It serves the repo over local HTTP and ignores blocked Google Fonts requests.
- All three must pass. For visual changes, also screenshot the page in light and dark themes.
- `.github/workflows/checks.yml` runs all three checks on every pull request and every push to `main`. It installs `playwright-core` with `--no-save`, never runs `playwright install`, and uses the runner's Google Chrome. A PR whose `checks` run fails is not ready to merge. The workflow does not build or deploy anything; Pages still serves `main` as is. `node_modules/` is git-ignored; never commit it.

## Conventions

- Keep the file a complete standalone page: `<!doctype html>`, `<meta charset="utf-8">`, viewport meta, title in `<head>`.
- Match the surrounding code style. Keep the light/dark theme tokens working.
- Copyright: `© 2026 millibus. All rights reserved.` It appears in the page footer and the README. There is deliberately no LICENSE file; do not add one unless asked.
- The page footer credits the data sources and links to the Sources view. Keep it. When a new independent evaluator starts supplying scores, add it to the footer list and the README.
- `AGENTS.md` restates these rules as review guidelines for the Codex review bot. When you change a rule here, change it there too.
