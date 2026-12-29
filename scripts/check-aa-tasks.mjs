#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const AA_SOURCE_PATH = join(root, "docs/aa-task-source-2026-12-13.json");
const source = JSON.parse(readFileSync(AA_SOURCE_PATH, "utf8"));

const r1 = v => Math.round(v * 10) / 10;
const rCost = v => (v === 0 ? 0 : v < 0.01 ? Math.round(v * 1000) / 1000 : Math.round(v * 100) / 100);
const effSlug = r => r.effort?.slug || (/Non-reasoning/i.test(r.suffix || r.name) ? "none" : null);

export function checkAATasks(html, parsed = null) {
  const errors = [], fail = s => errors.push("AA_TASK_SNAPSHOT: " + s);
  const match = html.match(/const AA_TASK_SNAPSHOT = (\{[^\n]+\});/);
  if (!match) return ["AA_TASK_SNAPSHOT: missing embedded source snapshot"];
  let data;
  try { data = JSON.parse(match[1]); } catch { return ["AA_TASK_SNAPSHOT: invalid JSON"]; }
  if (!isDeepStrictEqual(data, source)) fail("embedded data differs from the checked-in primary-source extract");
  if (data.source !== "https://artificialanalysis.ai/models") fail("unexpected primary source");
  if (data.methodologySource !== "https://artificialanalysis.ai/methodology/intelligence-benchmarking") fail("missing methodology primary source");
  if (data.indexVersion !== "5.0.2" || data.boardIndexVersion !== "5.0.2") fail("snapshot versions must both be explicit 5.0.2; do not split Index versions");
  if (!/^2026-12-13T/.test(data.observedAt) || !Number.isFinite(Date.parse(data.observedAt))) fail("invalid or stale observation timestamp");
  if (!/^[a-f0-9]{64}$/.test(data.sourceRawSha256 || "")) fail("missing raw export fingerprint");
  if (!Array.isArray(data.rows)) return errors.concat("AA_TASK_SNAPSHOT: rows must be an array");
  if (data.rows.length !== data.sourceScoredCount - data.excluded.length) fail("scored source count minus explicit exclusions does not match row count");

  const seen = new Set(), slugs = new Set(), levels = new Set(["max", "xhigh", "high", "medium", "low", "persistent"]);
  const finite = (n, at) => { if (typeof n !== "number" || !Number.isFinite(n) || n < 0) fail(at + " must be finite and nonnegative"); };
  const close = (a, b) => Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(a), Math.abs(b));
  const sum = (o, total, parts, at) => { if (parts.every(k => o[k] != null) && o[total] != null && !close(o[total], parts.reduce((s, k) => s + o[k], 0))) fail(at + " components do not sum to " + total); };

  const byRel = new Map();
  for (const r of data.rows) {
    const at = r.name || r.id || "unnamed";
    if (seen.has(r.id)) fail(at + " duplicate source id");
    seen.add(r.id);
    if (slugs.has(r.slug)) fail(at + " duplicate source slug");
    slugs.add(r.slug);
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(r.id || "") || !/^[-a-z0-9]+$/.test(r.slug || "") || !/^[-a-z0-9]+$/.test(r.release?.slug || "")) fail(at + " missing exact source identity");
    if (!r.name || !r.creator?.name || typeof r.isOpenWeights !== "boolean") fail(at + " missing model metadata");
    if (r.name === "GPT-6 Luna (Non-reasoning)" || r.slug === "gpt-6-luna-non-reasoning") fail("owner-excluded Luna non-reasoning row");
    if (r.effort != null && (!levels.has(r.effort.slug) || !r.effort.label || !Number.isFinite(r.effort.level))) fail(at + " invalid explicit effort");
    finite(r.intelligenceIndex, at + " intelligence");
    if (r.intelligenceIndexTimePerTask != null) finite(r.intelligenceIndexTimePerTask, at + " time seconds");
    const t = r.intelligenceIndexOutputTokensPerTask;
    if (t != null) {
      for (const k of ["output", "answer", "reasoning"]) finite(t[k], at + " tokens " + k);
      sum(t, "output", ["answer", "reasoning"], at + " tokens");
    }
    for (const [label, c] of [["total cost", r.intelligenceIndexCost], ["cost/task", r.intelligenceIndexCostPerTask?.cost]]) {
      if (c == null) continue;
      for (const k of ["total", "input", "nonCacheInput", "cacheRead", "cacheWrite", "output", "reasoning", "answer"]) if (c[k] != null) finite(c[k], at + " " + label + " " + k);
      finite(c.total, at + " " + label + " total");
      sum(c, "total", ["input", "output"], at + " " + label);
      sum(c, "input", ["nonCacheInput", "cacheRead", "cacheWrite"], at + " " + label);
      sum(c, "output", ["reasoning", "answer"], at + " " + label);
    }
    const evals = r.intelligenceIndexCostPerTask?.evaluations;
    if (evals) {
      if (!evals.some(e => e.slug === "terminalbench-4-1") || evals.some(e => e.slug === "terminalbench-4-0")) fail(at + " per-task suite is not the captured v5.0.2 suite");
      for (const e of evals) finite(e.weightedCostPerTask, at + " " + e.slug);
      if (!close(evals.reduce((s, e) => s + e.weightedCostPerTask, 0), r.intelligenceIndexCostPerTask.cost.total)) fail(at + " weighted evaluation costs do not sum to cost/task");
    }
    if (!byRel.has(r.release.slug)) byRel.set(r.release.slug, []);
    byRel.get(r.release.slug).push(r);
  }

  const a = html.indexOf("const ASOF"), b = html.indexOf("/* ============================== rendering", a);
  if (parsed || (a >= 0 && b > a)) {
    let D = parsed;
    if (!D) {
      const bStart = html.indexOf("const BENCH", a), aaStart = html.indexOf("const AA_TASK_SNAPSHOT", bStart);
      const eStart = html.indexOf("const EFFORT =", aaStart), pStart = html.indexOf("const PRICES =", eStart);
      const code = bStart >= 0 && aaStart > bStart && eStart > aaStart && pStart > eStart
        ? html.slice(bStart, aaStart) + "\n" + html.slice(eStart, pStart)
        : html.slice(a, b);
      try {
        D = vm.runInNewContext(`(function(){${code}\nreturn {BENCH,MODELS,EFFORT};})()`);
      } catch {
        return errors.concat("AA_TASK_SNAPSHOT: failed to parse board data blocks");
      }
    }
    const { BENCH, MODELS, EFFORT } = D;
    if (!/v5\.0\.2/.test(BENCH.aaii?.l || "")) fail("BENCH.aaii must label the unified v5.0.2 cohort");
    if (!BENCH.aaii501?.arch) fail("BENCH.aaii501 must exist as an archived v5.0.1 column");
    if (BENCH.aaii502 || BENCH.costTask502) fail("legacy split v5.0.2 columns (aaii502/costTask502) must not coexist with a v5.0.2 board");
    const usedReleases = new Set();
    for (const m of MODELS) {
      if (!m.s?.aaii) continue;
      const urlMatch = (m.s.aaii[2] || "").match(/https:\/\/artificialanalysis\.ai\/models\/([-a-z0-9]+)/);
      if (!urlMatch) { fail(`MODELS["${m.name}"].s.aaii missing exact AA release URL`); continue; }
      const rslug = urlMatch[1];
      if (usedReleases.has(rslug)) fail(`MODELS["${m.name}"] duplicates AA release slug "${rslug}"`);
      usedReleases.add(rslug);
      const relRows = byRel.get(rslug);
      if (!relRows?.length) { fail(`MODELS["${m.name}"] release "${rslug}" not found in AA_TASK_SNAPSHOT`); continue; }
      const sorted = [...relRows].sort((x, y) => y.intelligenceIndex - x.intelligenceIndex || x.slug.localeCompare(y.slug));
      const top = sorted[0];
      if (m.s.aaii[0] !== r1(top.intelligenceIndex)) fail(`MODELS["${m.name}"].s.aaii ${m.s.aaii[0]} ≠ snapshot ${r1(top.intelligenceIndex)}`);
      const cpt = top.intelligenceIndexCostPerTask?.cost?.total ?? null;
      const expectCost = (m.name === "K2 Horizon 375B A23B" || cpt == null) ? null : rCost(cpt);
      const gotCost = m.s.costTask ? m.s.costTask[0] : null;
      if (gotCost !== expectCost) fail(`MODELS["${m.name}"].s.costTask ${gotCost} ≠ snapshot ${expectCost}`);
      const effs = sorted.map(effSlug);
      if (effs.every(e => e != null)) {
        const erows = EFFORT[m.name];
        if (!erows) fail(`EFFORT["${m.name}"] missing explicit v5.0.2 effort rows`);
        else if (erows.length !== sorted.length) fail(`EFFORT["${m.name}"] has ${erows.length} rows, snapshot has ${sorted.length}`);
        else sorted.forEach((sr, i) => {
          const [lvl, idx, cost] = erows[i];
          const scpt = sr.intelligenceIndexCostPerTask?.cost?.total ?? null;
          const expC = (m.name === "K2 Horizon 375B A23B" || scpt == null) ? null : rCost(scpt);
          if (lvl !== effs[i] || idx !== r1(sr.intelligenceIndex) || (cost ?? null) !== expC) {
            fail(`EFFORT["${m.name}"][${i}] [${lvl},${idx},${cost}] ≠ snapshot [${effs[i]},${r1(sr.intelligenceIndex)},${expC}]`);
          }
        });
      } else if (EFFORT[m.name]) {
        fail(`EFFORT["${m.name}"] must not invent effort labels for unlabelled AA variants`);
      }
    }
    const astra = MODELS.find(m => m.name === "GPT-6.3 Astra");
    if (!astra?.s?.aaii || astra.s.aaii[0] !== 64 || (EFFORT["GPT-6.3 Astra"] || []).length !== 6) {
      fail("GPT-6.3 Astra must be in the unified v5.0.2 cohort with all 6 effort rows");
    }
  }
  return errors;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const html = readFileSync(process.argv[2] || join(root, "index.html"), "utf8"), errors = checkAATasks(html);
  errors.forEach(e => console.error(e));
  console.log(`AA task snapshot: ${source.rows.length} variants · ${errors.length} error(s)`);
  process.exit(errors.length ? 1 : 0);
}
