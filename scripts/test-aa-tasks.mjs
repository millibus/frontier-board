#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { chromium } from "playwright-core";
import { checkAATasks, AA_SOURCE_PATH } from "./check-aa-tasks.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), html = readFileSync(join(root, "index.html"), "utf8");
const source = JSON.parse(readFileSync(AA_SOURCE_PATH, "utf8"));
const bStart = html.indexOf("const BENCH"), aaStart = html.indexOf("const AA_TASK_SNAPSHOT", bStart);
const eStart = html.indexOf("const EFFORT =", aaStart), pStart = html.indexOf("const PRICES =", eStart);
const boardData = vm.runInNewContext(`(function(){${html.slice(bStart, aaStart)}\n${html.slice(eStart, pStart)}\nreturn {BENCH,MODELS,EFFORT};})()`);
assert.deepEqual(checkAATasks(html, boardData), []);
const changed = f => {
  const d = structuredClone(source);
  f(d);
  return html.replace(/const AA_TASK_SNAPSHOT = (\{[^\n]+\});/, "const AA_TASK_SNAPSHOT = " + JSON.stringify(d) + ";");
};
for (const [f, pattern] of [
  [s => s.rows[0].intelligenceIndexTimePerTask = -1, /nonnegative/],
  [s => s.rows[0].intelligenceIndexOutputTokensPerTask.output += 100, /components/],
  [s => s.rows[0].intelligenceIndexCost.total += 100, /components/],
  [s => s.rows[0].intelligenceIndex += 1, /differs/],
  [s => s.rows.push(s.rows[0]), /duplicate/],
  [s => s.indexVersion = "5.0.1", /versions/],
  [s => s.boardIndexVersion = "5.0.1", /versions/],
  [s => s.observedAt = "2026-11-30T04:35:29.334153+00:00", /timestamp/],
  [s => s.rows[0].intelligenceIndexCostPerTask.evaluations[0].slug = "terminalbench-4-0", /suite/],
  [s => s.rows[0].effort.slug = "invented", /effort/],
  [s => s.rows[0].name = "GPT-6 Luna (Non-reasoning)", /owner-excluded/]
]) assert(checkAATasks(changed(f), boardData).some(e => pattern.test(e)), String(pattern));
const drifted = html.replace(/aaii:\[64,"ind","AA Index v5\.0\.2, max effort/, 'aaii:[63,"ind","AA Index v5.0.2, max effort');
assert(checkAATasks(drifted).some(e => /GPT-6\.3 Astra.*≠ snapshot 64/.test(e)), "board drift not rejected");
console.log("AA validator: 12 corruption and drift regressions rejected");

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const problems = [], stats = [];
const fontsRe = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const openPage = async (viewport = { width: 1440, height: 1000 }) => {
  const p = await browser.newPage({ viewport });
  if (!process.env.TEST_WEB_FONTS) await p.route(fontsRe, r => r.abort());
  p.on("pageerror", e => problems.push(e.message));
  return p;
};
const selectChartOn = async (p, id) => {
  const link = p.locator(`[data-chart="${id}"]`);
  if (!(await link.isVisible())) await p.click("#chartmore summary");
  await link.click();
};
try {
  const base = pathToFileURL(join(root, "index.html")).href;
  const metrics = {
    tasktokens: r => r.intelligenceIndexOutputTokensPerTask?.output,
    tasktime: r => r.intelligenceIndexTimePerTask == null ? null : r.intelligenceIndexTimePerTask / 60,
    taskcost: r => r.intelligenceIndexCostPerTask?.cost.total,
    tasktotal: r => r.intelligenceIndexCost?.total
  };

  const mainTask = (async () => {
  const page = await openPage({ width: 1440, height: 1000 });
  try {
  const selectChart = id => selectChartOn(page, id);
  await page.goto(base + "?tab=charts&lens=api&chart=tasktokens&models=all");
  assert.equal(await page.locator("#aatask-table tbody tr").count(), source.rows.length);
  for (const [id, valueOf] of Object.entries(metrics)) {
    assert.equal(await page.locator(`[data-chart="${id}"]`).count(), 1, id);
    await selectChart(id);
    assert(await page.isVisible(`#ch-${id}`));
    assert.equal(await page.locator(`#c-${id} svg`).count(), 1);
    assert.equal(await page.evaluate(id => secOK(id), id), true);
    const positive = r => valueOf(r) > 0;
    const expected = source.rows.filter(positive).length;
    assert.equal(await page.evaluate(id => aaTaskRows(id).length, id), expected);
    const measured = await page.evaluate(id => aaTaskRows(id).map(r => [r.id, r.intelligenceIndex, AA_TASK_CHARTS.find(c => c.id === id).get(r)]), id);
    for (const [rid, index, value] of measured) {
      const r = source.rows.find(r => r.id === rid);
      assert.equal(index, r.intelligenceIndex);
      assert.equal(value, valueOf(r));
    }
    const astraRows = source.rows.filter(r => r.release.slug === "gpt-6-3-astra" && positive(r));
    assert.equal(astraRows.length, id === "tasktime" ? 5 : 6, `${id} expected Astra count`);
    for (const ar of astraRows) assert(measured.some(([rid]) => rid === ar.id), `${id} missing ${ar.slug}`);
    const missing = source.rows.filter(r => valueOf(r) == null).length, zeros = source.rows.filter(r => valueOf(r) === 0).length;
    assert.equal(expected + missing + zeros, source.rows.length);
    assert.equal(await page.locator(`#${id}-count`).textContent(),
      `${expected} of ${source.rows.length} settings${missing ? ` · ${missing} missing` : ""}${zeros ? ` · ${zeros} zero (log scale)` : ""}`);
    stats.push(`${id}: ${expected} exact source pairs`);
    for (const eff of ["high", "persistent"]) {
      await page.selectOption(`#${id}-effort`, eff);
      const n = source.rows.filter(r => r.effort?.slug === eff && positive(r)).length;
      assert((await page.locator(`#${id}-count`).textContent()).startsWith(`${n} of `));
      if (n > 0) assert.equal(await page.evaluate(id=>aaTaskRows(id,state.taskEffort).length,id), n);
    }
    await page.selectOption(`#${id}-effort`, "all");
    await page.click("#taskbars");
    const groups = new Map();
    for (const row of source.rows.filter(r => valueOf(r) != null)) {
      const key = row.release.slug;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(valueOf(row));
    }
    const ranges = await page.locator(`#c-${id} .taskrow`).evaluateAll(rows => rows.map(r => [r.dataset.release, +r.dataset.low, +r.dataset.high]));
    assert.deepEqual(ranges, [...groups].map(([k, xs]) => [k, Math.min(...xs), Math.max(...xs)]).sort((a, b) => b[2] - a[2]));
    assert.equal(await page.locator(`#ch-${id} #aatask-table tbody tr`).count(), source.rows.length);
    await page.click("#taskscatter");
  }

  const expectedPairs = id => source.rows.flatMap(r => {
    const x = metrics[id](r);
    return x > 0 ? [[r.id, x, r.intelligenceIndex]] : [];
  });
  const rendered = id => page.evaluate(id => {
    const original = scatterSvg, old = state.sec; let points = null;
    try {
      state.sec = id;
      scatterSvg = (pts, opts) => { if (opts.host.id === "c-" + id) points = pts.map(p => [p.sourceId, p.x, p.y]); return original(pts, opts); };
      renderAATasks();
      return points;
    } finally { scatterSvg = original; state.sec = old; }
  }, id);

  const boardCheck = await page.evaluate(() => {
    const top3 = [...MODELS].filter(m => !ARCHIVE.has(m.name) && ["frontier", "challenger"].includes(m.tier) && val(m, "aaii") != null)
      .sort((a, b) => val(b, "aaii") - val(a, "aaii") || a.name.localeCompare(b.name)).slice(0, 3).map(m => [m.name, val(m, "aaii")]);
    const plans = Object.fromEntries(["chatgpt-plus", "chatgpt-pro200", "mplan-go", "glm-lite"].map(id => {
      const b = planBest(PLANS.find(p => p.id === id));
      return [id, b ? [b.m.name, b.r.e, b.r.aaii] : null];
    }));
    const before = {
      order: [...MODELS].filter(m => passes(m)).sort((a, b) => (val(b, "aaii") ?? -1) - (val(a, "aaii") ?? -1) || a.name.localeCompare(b.name)).map(m => m.name),
      cands: effCands().map(m => m.name),
      plus: planBest(PLANS.find(p => p.id === "chatgpt-plus"))?.m.name,
      ppp: MODELS.filter(m => val(m, "price") != null && val(m, "aaii") != null).map(m => [m.name, +(val(m, "price") / val(m, "aaii")).toFixed(6)])
    };
    const saved = MODELS.map(m => [m.s.aaii501, m.s.aaii4]);
    const unscored = MODELS.find(m => !m.s.aaii && !m.s.aaii501);
    try {
      MODELS.forEach(m => { if (m.s.aaii501) m.s.aaii501 = [9999, "ind"]; if (m.s.aaii4) m.s.aaii4 = [9999, "ind"]; });
      if (unscored) unscored.s.aaii501 = [9999, "ind"];
      PLAN_PTS.clear();
      const after = {
        order: [...MODELS].filter(m => passes(m)).sort((a, b) => (val(b, "aaii") ?? -1) - (val(a, "aaii") ?? -1) || a.name.localeCompare(b.name)).map(m => m.name),
        cands: effCands().map(m => m.name),
        plus: planBest(PLANS.find(p => p.id === "chatgpt-plus"))?.m.name,
        ppp: MODELS.filter(m => val(m, "price") != null && val(m, "aaii") != null).map(m => [m.name, +(val(m, "price") / val(m, "aaii")).toFixed(6)]),
        unscoredEff: unscored ? effRowsAll(unscored).length : 0
      };
      return { top3, plans, isolated: JSON.stringify(before) === JSON.stringify({ order: after.order, cands: after.cands, plus: after.plus, ppp: after.ppp }) && after.unscoredEff === 0 };
    } finally {
      MODELS.forEach((m, i) => {
        if (saved[i][0] === undefined) delete m.s.aaii501; else m.s.aaii501 = saved[i][0];
        if (saved[i][1] === undefined) delete m.s.aaii4; else m.s.aaii4 = saved[i][1];
      });
      PLAN_PTS.clear();
    }
  });
  assert.deepEqual(boardCheck.top3, [["Claude Fable 5.2", 64.8], ["GPT-6.3 Astra", 64], ["Gemini 4 Neon", 61.5]]);
  assert.deepEqual(boardCheck.plans["chatgpt-plus"], ["GPT-6.3 Astra", "max", 64]);
  assert.deepEqual(boardCheck.plans["chatgpt-pro200"], ["GPT-6.3 Astra", "max", 64]);
  assert.deepEqual(boardCheck.plans["mplan-go"], ["MiniMax M4", "max", 46.7]);
  assert.deepEqual(boardCheck.plans["glm-lite"], ["GLM-5.4", "max", 41.7]);
  assert.equal(boardCheck.isolated, true, "legacy v5.0.1/v4 scores leaked into current board ranking, effort, PPP or plans");

  for (const mutate of [false, true]) {
    if (mutate) await page.evaluate(() => {
      MODELS.forEach(m => { if (m.s.aaii) m.s.aaii[0] = 9999; });
      Object.values(EFFORT).flat().forEach(r => { r[1] = 9999; r[2] = 9999; });
      Object.values(PRICES).forEach(p => { p.in = 9999; p.out = 9999; });
    });
    for (const id of Object.keys(metrics)) assert.deepEqual(await rendered(id), expectedPairs(id), `${id} plotted points differ from source (board mutated: ${mutate})`);
  }
  } finally { await page.close(); }
  })();

  const deepLinkTask = (async () => {
  const page = await openPage({ width: 1440, height: 1000 });
  try {
  const selectChart = id => selectChartOn(page, id);
  const rendered = id => page.evaluate(id => {
    const original = scatterSvg, old = state.sec; let points = null;
    try {
      state.sec = id;
      scatterSvg = (pts, opts) => { if (opts.host.id === "c-" + id) points = pts.map(p => [p.sourceId, p.x, p.y]); return original(pts, opts); };
      renderAATasks();
      return points;
    } finally { scatterSvg = original; state.sec = old; }
  }, id);
  await page.goto(base + "?tab=charts&chart=taskcost&models=all");
  await selectChart("effcost");
  await page.click('[data-cmp="reset-view"]');
  await selectChart("taskcost");
  await page.click("#tasklinear");
  assert.equal(await page.getAttribute("#tasklinear", "aria-pressed"), "true");
  await page.click("#taskpareto");
  await page.click("#tasklabels");
  await page.reload();
  assert(await page.isVisible("#ch-taskcost .frontline"));
  assert.equal(await page.locator("#ch-taskcost .ptlab").count(), 0);
  const costs = source.rows.map(metrics.taskcost).filter(Number.isFinite).sort((a,b) => a-b);
  assert.deepEqual((await rendered("taskcost")).map(r => r[1]).sort((a,b) => a-b), costs);
  await page.click("#taskbars");
  await page.click("#taskgroup");
  await page.click("#taskasc");
  await page.reload();
  assert.deepEqual(await page.locator("#c-taskcost .taskrow").evaluateAll(rows => rows.map(r => +r.dataset.high)), costs);
  await page.selectOption("#taskcost-effort", "persistent");
  await selectChart("tasktime");
  assert.equal(await page.locator("#c-tasktime .taskrow").count(), source.rows.filter(r => r.effort?.slug === "persistent" && metrics.tasktime(r) != null).length);
  await page.goto(base + "?tab=charts&chart=tasktotal");
  assert(await page.locator("#ch-tasktotal").isVisible(), "total-cost deep link did not select API lens");
  await selectChart("tasktime");
  for (const theme of ["dark", "light"]) {
    await page.click(`.themesw button[data-t="${theme}"]`);
    if (process.env.AA_SCREENSHOTS) {
      mkdirSync(process.env.AA_SCREENSHOTS, { recursive: true });
      await page.locator("#ch-tasktime").screenshot({ path: join(process.env.AA_SCREENSHOTS, `aa-time-${theme}.png`), style: ".top,.rail{visibility:hidden!important}" });
    }
  }
  } finally { await page.close(); }
  })();

  const phoneTask = (async () => {
  const page = await openPage({ width: 390, height: 844 });
  try {
  const selectChart = id => selectChartOn(page, id);
  await page.goto(base + "?tab=charts&chart=tasktokens&models=all");
  assert(await page.locator("#ch-tasktokens").isVisible());
  for (const id of ["tasktokens", "tasktime"]) {
    await selectChart(id);
    const box = await page.locator(`#c-${id} svg`).boundingBox();
    assert(box.width > 200 && box.x + box.width <= 391, `${id} overflows phone`);
  }
  await selectChart("tasktokens");
  await page.click("#taskbars");
  await page.click("#taskgroup");
  const exportSize = await page.evaluate(async () => {
    const png = await chartPNG();
    const bitmap = await createImageBitmap(png.blob);
    return [bitmap.width, bitmap.height];
  });
  assert(exportSize[0] >= 600 && exportSize[1] > 5000 && exportSize[1] <= 16000, "full phone bars PNG");
  } finally { await page.close(); }
  })();

  await Promise.all([mainTask, deepLinkTask, phoneTask]);
  assert.deepEqual(problems, []);
  console.log(stats.join(" · "));
  console.log("AA browser: unified v5.0.2 board, Astra/plan reachability, effort filters, source parity, missing measures, legacy v5.0.1 isolation, deep links, themes and phone layout passed");
} finally { await browser.close(); }
