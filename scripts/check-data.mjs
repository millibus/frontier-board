#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { checkAATasks } from "./check-aa-tasks.mjs";

const file = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), "..", "index.html");
const html = readFileSync(file, "utf8");
const errors = [], warnings = [];
const err = m => errors.push(m), warn = m => warnings.push(m);

function slice(from, to) {
  const a = html.indexOf(from), b = html.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`Could not find ${from} … ${to} in ${file}`);
  return html.slice(a, b);
}
const dataJs = slice("const ASOF", "/* ============================== rendering");
const cavJs = slice("const CAVEATS=", "function renderSources");
const D = vm.runInNewContext(`(function(){${dataJs}\n${cavJs}\nreturn {ASOF,ASOF_NOTE,BENCH,MODELS,EFFORT,PRICES,CHANGELOG,CAVEATS,PLAN_ASOF,PLAN_BASE_READ,PLAN_READ,PLAN_FAMILIES,PLANS};})()`);
const { ASOF, ASOF_NOTE, BENCH, MODELS, EFFORT, PRICES, CHANGELOG, CAVEATS, PLAN_ASOF, PLAN_BASE_READ, PLAN_READ, PLAN_FAMILIES, PLANS } = D;
const listConst = name => {
  const m = html.match(new RegExp(`const ${name}=\\[([\\s\\S]*?)\\];`));
  if (!m) throw new Error(`Could not find ${name}`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]);
};
const BENCH_ORDER = listConst("BENCH_ORDER");
const EFF_ORDER = listConst("EFF_ORDER");

const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const M = "(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)";
const dayOf = (y, mon, d) => (d >= 1 && d <= new Date(Date.UTC(y, MON[mon] + 1, 0)).getUTCDate()) ? Date.UTC(y, MON[mon], d) : NaN;
function latestDate(text) {
  const t = String(text);
  let m = t.match(new RegExp(`^(\\d{1,2}) ${M} (\\d{4})(?: · (.+))?$`));
  if (m) {
    const year = +m[3], dates = [dayOf(year, m[2], +m[1])];
    for (const x of (m[4] || "").matchAll(new RegExp(`\\b(\\d{1,2}) ${M}(?: (\\d{4}))?\\b`, "g"))) dates.push(dayOf(x[3] ? +x[3] : year, x[2], +x[1]));
    return dates.some(Number.isNaN) ? null : new Date(Math.max(...dates));
  }
  m = t.match(new RegExp(`^${M}(?:–${M})? (\\d{4})$`));
  if (m) return new Date(Date.UTC(+m[3], MON[m[2] || m[1]] + 1, 0));
  return null;
}
const relDate = r => /^\d{4}-\d{2}-\d{2}$/.test(r) ? new Date(r + "T00:00:00Z") : null;

const GROUPS = ["headline", "speed", "coding", "agentic", "reasoning"];
const FORMATS = ["pct", "usd2", "usd3", "n0", "n1", "ctx", "min"];
const NOT_IN_ORDER = ["price", "costTask", "ttft", "arc2cost", "weirdmlCost"];
for (const [k, B] of Object.entries(BENCH)) {
  for (const f of ["l", "s", "g", "f", "src", "url", "asof", "d"]) if (B[f] == null || B[f] === "") err(`BENCH.${k}: missing ${f}`);
  if (!GROUPS.includes(B.g)) err(`BENCH.${k}: unknown group "${B.g}"`);
  if (!FORMATS.includes(B.f)) err(`BENCH.${k}: unknown format "${B.f}"`);
  if (B.hi !== 0 && B.hi !== 1) err(`BENCH.${k}: hi must be 0 or 1`);
  if (!BENCH_ORDER.includes(k) && !NOT_IN_ORDER.includes(k)) err(`BENCH.${k}: not listed in BENCH_ORDER`);
  if (B.asof !== "undated" && !latestDate(B.asof)) err(`BENCH.${k}: asof "${B.asof}" is unreadable — use "D Mon YYYY" (optionally " · note"), "Mon YYYY", "Mon–Mon YYYY" or "undated"`);
}
for (const k of BENCH_ORDER) if (!BENCH[k]) err(`BENCH_ORDER: "${k}" has no BENCH entry`);

const names = new Set();
const byName = {};
for (const m of MODELS) {
  const id = `MODELS["${m.name}"]`;
  if (names.has(m.name)) err(`${id}: duplicate model name`);
  names.add(m.name); byName[m.name] = m;
  if (!m.prov) err(`${id}: missing prov`);
  if (!["frontier", "challenger", "legacy"].includes(m.tier)) err(`${id}: unknown tier "${m.tier}"`);
  if (typeof m.open !== "boolean") err(`${id}: open must be true or false`);
  if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(m.rel || "")) err(`${id}: rel "${m.rel}" is not YYYY, YYYY-MM or YYYY-MM-DD`);
  for (const [k, t] of Object.entries(m.s || {})) {
    const at = `${id}.s.${k}`;
    if (!BENCH[k]) { err(`${at}: unknown benchmark id`); continue; }
    if (!Array.isArray(t) || t.length < 2 || t.length > 3) { err(`${at}: must be [value, quality, optional note]`); continue; }
    if (typeof t[0] !== "number" || !Number.isFinite(t[0])) err(`${at}: value is not a finite number`);
    if (!["ind", "ven", "unv"].includes(t[1])) err(`${at}: quality "${t[1]}" is not ind/ven/unv`);
    if (t.length === 3 && typeof t[2] !== "string") err(`${at}: note must be a string`);
    if (k === "ctx" && t[1] !== "ven") err(`${at}: context windows come from provider docs and must be "ven"`);
    if (k === "price" && /computed/i.test(t[2] || "") && t[1] !== "ven") err(`${at}: a price the board computed from list prices must be "ven"`);
    if (["aaii", "costTask"].includes(k) && /v?5\.0\.1/.test(t[2] || "")) err(`${at}: legacy v5.0.1 observation belongs in archived aaii501, not current v5.0.2`);
    if (["aaii", "costTask"].includes(k) && !/v5\.0\.2/.test(t[2] || "")) err(`${at}: explicit v5.0.2 provenance required`);
    if (k === "costTask" && !m.s.aaii) err(`${at}: requires a version-matched aaii observation`);
    if (k === "aaii501" && /v?5\.0\.2/.test(t[2] || "")) err(`${at}: v5.0.2 observation must not enter archived aaii501`);
    const asof = latestDate(BENCH[k].asof), rel = relDate(m.rel);
    if (asof && rel && rel > asof) err(`${at}: model released ${m.rel} but BENCH.${k}.asof is "${BENCH[k].asof}" — bump asof`);
  }
  const note = m.note || "", aaii = m.s?.aaii?.[0];
  for (const x of note.matchAll(/\b(?:Index(?: score)?(?: of| at)?|(?:scores|measures) it(?: at)?)\s+(\d{1,2}(?:\.\d)?)\b(?!\.\d|\d|%)/g)) {
    const n = +x[1];
    if (aaii == null) err(`${id}.note: quotes "${x[0]}" but the model has no aaii score`);
    else if (Math.abs(n - aaii) > 1e-9) err(`${id}.note: quotes "${x[0]}" but aaii is ${aaii}`);
  }
  const speed = m.s?.speed?.[0];
  for (const x of note.matchAll(/([\d,]+) tokens per second/g)) {
    const n = +x[1].replace(/,/g, "");
    if (speed != null && n !== speed && !note.includes(String(speed))) warn(`${id}.note: says ${x[0]} but speed is ${speed}`);
  }
  const webdev = m.s?.webdev?.[0];
  for (const x of note.matchAll(/(?:\b(\d{4}) on (?:Arena )?WebDev\b|\b(?:Arena )?WebDev(?: Arena)?(?: rates it| gives| is| at| has [^.;]*? at)? (\d{4})\b)/g)) {
    const n = +(x[1] || x[2]);
    if (webdev == null) err(`${id}.note: quotes "${x[0]}" but the model has no webdev score`);
    else if (n !== webdev) err(`${id}.note: quotes "${x[0]}" but webdev is ${webdev}`);
  }
  const tauNote = m.s?.tau2air?.[2] || "";
  const tauUrlDate = tauNote.match(/benchmark-leaderboard\/(\d{4}-\d{2}-\d{2})\.json/);
  const tauAsof = latestDate(BENCH.tau2air?.asof);
  if (tauUrlDate && tauAsof && new Date(tauUrlDate[1] + "T00:00:00Z") > tauAsof) {
    err(`${id}.s.tau2air: export URL date ${tauUrlDate[1]} is later than BENCH.tau2air.asof "${BENCH.tau2air.asof}"`);
  }
}

const effortNames = new Set();
for (const [, name] of slice("const EFFORT =", "const PRICES =").matchAll(/^\s*"([^"]+)":\s*\[/gm)) {
  if (effortNames.has(name)) err(`EFFORT["${name}"]: duplicate model entry`);
  effortNames.add(name);
}
for (const [n, rows] of Object.entries(EFFORT)) {
  const m = byName[n];
  if (!m) { err(`EFFORT["${n}"]: no model with that name`); continue; }
  if (n === "GPT-6 Luna" && rows.some(r => r[0] === "none")) err(`EFFORT["${n}"]: owner-excluded non-reasoning (none) row must be omitted`);
  rows.forEach((r, i) => {
    if (r.length !== 5) err(`EFFORT["${n}"][${i}]: must be [level, index, cost, tok/s, ttft]`);
    if (rows.length > 1 && !EFF_ORDER.includes(r[0])) err(`EFFORT["${n}"][${i}]: level "${r[0]}" is not in EFF_ORDER`);
  });
  const [, idx, cost, spd] = rows[0];
  if (m.s.aaii && m.s.aaii[0] !== idx) err(`EFFORT["${n}"]: first row index ${idx} ≠ aaii ${m.s.aaii[0]}`);
  if ((m.s.costTask?.[0] ?? null) !== (cost ?? null)) err(`EFFORT["${n}"]: first row cost ${cost} ≠ costTask ${m.s.costTask?.[0] ?? null}`);
  if (m.s.speed && spd != null && m.s.speed[0] !== spd) warn(`EFFORT["${n}"]: first row speed ${spd} ≠ speed ${m.s.speed[0]}`);
}
for (const [n, p] of Object.entries(PRICES)) {
  if (!byName[n]) err(`PRICES["${n}"]: no model with that name`);
  for (const f of ["in", "out"]) if (typeof p[f] !== "number") err(`PRICES["${n}"]: ${f} must be a number`);
}

for (const e of checkAATasks(html, { BENCH, MODELS, EFFORT })) err(e);

const planAsof = latestDate(PLAN_ASOF);
if (!planAsof) err(`PLAN_ASOF "${PLAN_ASOF}" is unreadable — use "D Mon YYYY"`);
else if (latestDate(ASOF) && planAsof > latestDate(ASOF)) err(`PLAN_ASOF "${PLAN_ASOF}" is later than ASOF "${ASOF}"`);
const planBaseRead = latestDate(PLAN_BASE_READ);
if (!planBaseRead) err(`PLAN_BASE_READ "${PLAN_BASE_READ}" is unreadable — use "D Mon YYYY"`);
else if (planAsof && planBaseRead > planAsof) err(`PLAN_BASE_READ "${PLAN_BASE_READ}" is later than PLAN_ASOF "${PLAN_ASOF}"`);
for (const [f, d] of Object.entries(PLAN_READ || {})) {
  if (!PLAN_FAMILIES[f]) err(`PLAN_READ.${f}: unknown plan family`);
  const rd = latestDate(d);
  if (!rd) err(`PLAN_READ.${f} "${d}" is unreadable — use "D Mon YYYY"`);
  else if (planAsof && rd > planAsof) err(`PLAN_READ.${f} "${d}" is later than PLAN_ASOF "${PLAN_ASOF}"`);
}
for (const [f, F] of Object.entries(PLAN_FAMILIES)) {
  const id = `PLAN_FAMILIES.${f}`;
  for (const k of ["vendor", "l", "url", "surf", "burn", "over"]) if (typeof F[k] !== "string" || !F[k]) err(`${id}: missing ${k}`);
  if (!["flat", "metered"].includes(F.kind)) err(`${id}: kind must be "flat" or "metered"`);
  if (!/^https:\/\//.test(F.url || "")) err(`${id}: url must be an https link to the vendor's own page`);
  if (F.eff && (!Array.isArray(F.eff) || !F.eff.length)) err(`${id}: eff must be a non-empty list, or left out when the vendor publishes none`);
  for (const e of F.eff || []) if (!EFF_ORDER.includes(e)) err(`${id}: effort level "${e}" is not in EFF_ORDER`);
  if (F.atList && F.kind !== "metered") err(`${id}: atList only applies to a metered family`);
  if (!PLANS.some(p => p.fam === f)) err(`${id}: no plan uses this family`);
}
const planIds = new Set();
for (const p of PLANS) {
  const id = `PLANS["${p.id}"]`, F = PLAN_FAMILIES[p.fam];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.id || "")) err(`${id}: id must be lower-case words joined by hyphens (it goes in the URL)`);
  if (planIds.has(p.id)) err(`${id}: duplicate plan id`);
  planIds.add(p.id);
  if (p.id === "mine") err(`${id}: "mine" is reserved for the visitor's own plans`);
  if (!F) { err(`${id}: unknown family "${p.fam}"`); continue; }
  if (typeof p.name !== "string" || !p.name) err(`${id}: missing name`);
  if (typeof p.usd !== "number" || !Number.isFinite(p.usd) || p.usd < 0) err(`${id}: usd must be the monthly price, a number of dollars`);
  if (p.yr != null && (typeof p.yr !== "number" || !Number.isFinite(p.yr) || p.yr <= p.usd || p.yr > p.usd * 12)) err(`${id}: yr ${p.yr} is not a plausible price for a year (more than a month, at most twelve)`);
  if (p.x != null && (typeof p.x !== "number" || !Number.isFinite(p.x) || !(p.x > 0))) err(`${id}: x must be a positive number, or left out when the vendor publishes no usage figure`);
  if (p.x != null && !F.xu) err(`${id}: has x but its family has no xu unit`);
  for (const field of ["eff", "pin"]) {
    const levels = p[field];
    if (levels == null) continue;
    if (!Array.isArray(levels) || !levels.length) err(`${id}: ${field} must be a non-empty list of effort levels`);
    else for (const e of levels) if (!EFF_ORDER.includes(e)) err(`${id}: ${field} effort level "${e}" is not in EFF_ORDER`);
  }
  if (typeof p.lim !== "string" || !p.lim) err(`${id}: missing lim (the limits as the vendor publishes them)`);
  if (typeof p.note !== "string") err(`${id}: note must be a string ("" if there is nothing to add)`);
  const ms = Object.entries(p.models || {});
  if (!ms.length) err(`${id}: must include at least one model on the board`);
  for (const [n, note] of ms) {
    if (!byName[n]) { err(`${id}: no model named "${n}"`); continue; }
    if (typeof note !== "string") err(`${id}: the access note for "${n}" must be a string`);
    const rel = relDate(byName[n].rel);
    if (planAsof && rel && rel > planAsof) err(`${id}: "${n}" was released ${byName[n].rel}, after PLAN_ASOF "${PLAN_ASOF}"`);
  }
}

if (!CHANGELOG.length) err("CHANGELOG is empty");
else {
  if (CHANGELOG[0].d !== ASOF) err(`ASOF "${ASOF}" ≠ newest CHANGELOG date "${CHANGELOG[0].d}"`);
  let prev = null;
  CHANGELOG.forEach((e, i) => {
    const d = latestDate(e.d);
    if (!d) err(`CHANGELOG[${i}]: unreadable date "${e.d}"`);
    else if (prev && d > prev) err(`CHANGELOG[${i}] "${e.d}" is newer than the entry above it — keep newest first`);
    if (d) prev = d;
    if (!e.items?.length) err(`CHANGELOG[${i}]: no items`);
    (e.items || []).forEach(([t, x], j) => {
      if (!["add", "data", "rescale", "move", "feature"].includes(t)) err(`CHANGELOG[${i}].items[${j}]: unknown tag "${t}"`);
      if (!x) err(`CHANGELOG[${i}].items[${j}]: empty text`);
    });
  });
}
if (!ASOF_NOTE.includes(ASOF)) warn(`ASOF_NOTE does not mention ASOF "${ASOF}"`);
if (!CAVEATS.every(c => c.length === 2 && c[0] && c[1])) err("CAVEATS: every entry must be [title, text]");

const BANNED = ["llm-stats", "llmstats", "benchlm", "modelcap", "benchgecko", "neosignal", "localaimaster"];
for (const b of BANNED) {
  const i = html.toLowerCase().indexOf(b);
  if (i >= 0) err(`Banned aggregator "${b}" is cited at line ${html.slice(0, i).split("\n").length}`);
}
if (!html.includes("© 2026 millibus. All rights reserved.")) err("Copyright line is missing from the page");

const nTuples = MODELS.reduce((a, m) => a + Object.keys(m.s || {}).length, 0);
for (const w of warnings) console.log("warn  " + w);
for (const e of errors) console.log("ERROR " + e);
console.log(`${MODELS.length} models · ${Object.keys(BENCH).length} benchmarks · ${nTuples} scores · ${PLANS.length} plans · ASOF ${ASOF} — ${errors.length} error(s), ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
