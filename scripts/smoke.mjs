#!/usr/bin/env node
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, extname, normalize, sep } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

function loadPlaywright() {
  const roots = [root];
  try { roots.push(execSync("npm root -g", { encoding: "utf8" }).trim()); } catch {}
  for (const r of roots) for (const pkg of ["playwright-core", "playwright"]) {
    try { return require(require.resolve(pkg, { paths: [r] })); } catch {}
  }
  console.error("playwright-core or playwright is not installed (locally or globally).");
  process.exit(2);
}
const { chromium } = loadPlaywright();

const html = readFileSync(join(root, "index.html"), "utf8");
const ASOF = html.match(/const ASOF = "([^"]+)"/)[1];
const nModels = (html.slice(html.indexOf("const MODELS"), html.indexOf("const EFFORT")).match(/\{name:"/g) || []).length;
const nPlans = (html.slice(html.indexOf("const PLANS"), html.indexOf("const CHANGELOG")).match(/\{id:"/g) || []).length;

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const fileCache = new Map();
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
  const file = join(root, path.endsWith(sep) ? path + "index.html" : path);
  if (!file.startsWith(root) || (!fileCache.has(file) && !existsSync(file))) { res.writeHead(404); return res.end(); }
  let buf = fileCache.get(file);
  if (!buf) { buf = readFileSync(file); fileCache.set(file, buf); }
  res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
  res.end(buf);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

const exe = process.env.CHROMIUM_PATH || (existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const problems = [];
const fontsRe = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const openContext = async (opts = {}) => {
  const ctx = await browser.newContext(opts);
  if (!process.env.TEST_WEB_FONTS) await ctx.route(fontsRe, r => r.abort());
  return ctx;
};
const openPage = async (opts = {}) => {
  const p = await browser.newPage(opts);
  if (!process.env.TEST_WEB_FONTS) await p.route(fontsRe, r => r.abort());
  return p;
};
const sharedCtx = await openContext();
const openSharedPage = async (viewport) => {
  const p = await sharedCtx.newPage();
  if (viewport) await p.setViewportSize(viewport);
  return p;
};
const MAX_BG = 5;
let bgActive = 0;
const bgQueue = [], bgDone = [];
const pumpBg = () => {
  while (bgActive < MAX_BG && bgQueue.length) {
    const item = bgQueue.shift();
    bgActive++;
    Promise.resolve().then(item.fn).then(item.resolve, item.reject).finally(() => { bgActive--; pumpBg(); });
  }
};
const enqueue = fn => {
  const p = new Promise((resolve, reject) => { bgQueue.push({ fn, resolve, reject }); pumpBg(); });
  void p.catch(() => {}); // Promise.all below still propagates failures.
  bgDone.push(p);
  return p;
};
const EXPECTED_CHARTS = ["index", "effort", "effcost", "efflat", "efflevel", "price", "speedq", "speed", "ttft", "blend", "ctx", "ppp", "tasktokens", "tasktime", "taskcost", "tasktotal"];
const API_CHARTS = ["price", "blend", "ppp", "taskcost", "tasktotal"];
const selectChart = async (p, id) => {
  const link = p.locator(`[data-chart="${id}"]`);
  if (await link.evaluate(a => !!a.closest("#chartmore")) && !await link.isVisible()) await p.click("#chartmore summary");
  await link.click();
  return true;
};
const svgScale = svg => svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
const benchmarkBar = p => p.locator('#benchhost [data-bench-bars="aaii"] svg');
const ignorable = u => fontsRe.test(u) || /\/favicon\.ico(\?|$)/.test(u);
let exportedCount = 0;
const output = process.env.SCREENSHOT_DIR;
if (output) mkdirSync(output, { recursive: true });
const fresh = async (u, viewport = { width: 1440, height: 900 }, shared = false) => {
  const p = shared ? await openSharedPage(viewport) : await openPage({ viewport });
  p.on("pageerror", e => problems.push(`comparison pageerror: ${e.message}`));
  await p.goto(u, { waitUntil: "load" });
  await p.evaluate(() => document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))));
  return p;
};
const runThemeExports = async (theme, withExtra) => {
  const p = await openPage({ viewport: { width: 1440, height: 1000 } });
  try {
    p.on("pageerror", e => problems.push(`chart workspace pageerror: ${e.message}`));
    await p.goto(url + "?tab=charts&lens=api", { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    const bad = m => problems.push("chart workspace: " + m);
    const shot = async name => { if (output) { await p.mouse.move(1, 1); await p.screenshot({ path: join(output, name + ".png") }); } };
    const sel = p.locator("nav[aria-label='Charts']");
    if (!(await sel.isVisible())) {
      bad("chart navigation is missing");
      return;
    }
    const ids = await p.locator("[data-chart]").evaluateAll(nodes => nodes.map(a => a.dataset.chart));
    if (withExtra) {
      if (ids.length !== EXPECTED_CHARTS.length || EXPECTED_CHARTS.some(id => !ids.includes(id))) bad(`chart navigation mismatch: ${ids.join(", ")}`);
      const first = sel.locator("a").first();
      await first.focus();
      if (!await first.evaluate(a => document.activeElement === a)) bad("chart links cannot receive keyboard focus");
      await first.press("Enter");
      if (!await p.isVisible("#ch-effcost")) bad("Enter did not activate the first chart link");
      await p.click("#pricing-tool");
      if (!await p.locator("[data-chart]").evaluateAll((links,api)=>links.every(a=>a.hidden===api.includes(a.dataset.chart)),API_CHARTS)) bad("monthly-plan lens did not hide API chart links");
      await p.click("#pricing-tool");
      if (await p.locator('#ch-ctx .legend i').count() !== 2 || !(await p.locator('#ch-ctx .legend').textContent()).includes('Grouped: open weights')) bad('missing ownership key for grouped context bars');
      await selectChart(p, "efflevel");
      if (!(await p.evaluate(() => { state.effLv = "max"; renderCharts(MODELS.filter(m => m.name === "Gemini 4 Neon")); const ok = state.effLv !== "max" && !!document.querySelector("#c-efflevel svg"); renderCharts(filtered()); return ok; }))) bad("same-effort sidebar failed to follow available-level fallback");
      exportedCount = ids.length;
    }
    await p.click(`.themesw [data-t="${theme}"]`);
    for (const id of ids) {
      await selectChart(p, id);
      if ((await p.locator('#chartstage > .card:visible').count()) !== 1 || !(await p.locator("#ch-" + id).isVisible())) bad(`${id}: not the sole active panel`);
      const grid = await p.locator(`#ch-${id} .gridline`).evaluateAll(ls => ls.every(l => l.getAttribute("y1") === l.getAttribute("y2") && getComputedStyle(l).strokeDasharray !== "none"));
      if (!grid) bad(`${id}: a gridline is vertical or solid`);
      const axes = await p.locator(`#ch-${id} .axtitle`).evaluateAll(ts => ts.every(t => getComputedStyle(t).textTransform !== "uppercase"));
      if (!axes) bad(`${id}: an axis uses uppercase styling`);
      const generated = await p.evaluate(async () => {
        const calls = [], proto = CanvasRenderingContext2D.prototype, original = proto.fillText, draw = proto.drawImage; let plotPixels = 0;
        const scratchA = window.__chkA || (window.__chkA = document.createElement("canvas"));
        const scratchB = window.__chkB || (window.__chkB = document.createElement("canvas"));
        const ctxA = scratchA.getContext("2d", { willReadFrequently: true });
        const ctxB = scratchB.getContext("2d", { willReadFrequently: true });
        proto.fillText = function(t, ...args) { calls.push(t); return original.call(this, t, ...args); };
        proto.drawImage = function(image, ...args) {
          if (image instanceof HTMLImageElement) {
            scratchA.width = image.naturalWidth; scratchA.height = image.naturalHeight;
            draw.call(ctxA, image, 0, 0);
            const d = new Uint32Array(ctxA.getImageData(0, 0, scratchA.width, scratchA.height).data.buffer);
            for (let i = 0; i < d.length; i++) if (d[i] >>> 24) { if (++plotPixels >= 200) break; }
          }
          return draw.call(this, image, ...args);
        };
        try {
          const out = await chartPNG(), im = await createImageBitmap(out.blob);
          scratchB.width = im.width; scratchB.height = im.height;
          ctxB.drawImage(im, 0, 0);
          const data = ctxB.getImageData(0, 0, scratchB.width, scratchB.height).data, bg = [data[0], data[1], data[2], data[3]];
          let different = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > 40) {
              if (++different >= 1000) break;
            }
          }
          im.close();
          return { id: out.id, type: out.blob.type, size: out.blob.size, width: scratchB.width, height: scratchB.height, bg, different, plotPixels, text: calls.join(" ") };
        } finally { proto.fillText = original; proto.drawImage = draw; }
      });
      const bg = theme === "dark" ? [22, 26, 31, 255] : [255, 255, 255, 255];
      if (generated.id !== id || generated.type !== "image/png" || generated.size < 3000 || generated.width < 640 || generated.height < 300 || generated.different < 1000 || generated.plotPixels < 200 || generated.bg.join() !== bg.join()) bad(`${theme}/${id}: invalid or blank PNG ${JSON.stringify(generated)}`);
      if (!generated.text.includes("Frontier Board") || !generated.text.includes(ASOF)) bad(`${id}: PNG omitted its snapshot footer`);
    }
    await selectChart(p, "effcost");
    const [download] = await Promise.all([p.waitForEvent("download"), p.click("#download-chart")]);
    const chunks = []; for await (const b of await download.createReadStream()) chunks.push(b); const png = Buffer.concat(chunks);
    if (png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" || download.suggestedFilename() !== `frontier-board-effcost-${theme}.png`) bad("Download PNG did not download the active chart with its theme");
    if (output) writeFileSync(join(output, `export-desktop-${theme}.png`), png);
    await p.waitForFunction(() => !document.querySelector("#download-chart").disabled);
    await shot(`desktop-effort-${theme}`);
    await selectChart(p, "index"); await shot(`desktop-index-${theme}`);
    if (withExtra) {
      const colours = await p.evaluate(() => {
        const all = effCands().map(m => m.name); effChange(all); const before = all.map(effColor);
        effChange([...all].reverse()); const reordered = all.map(effColor); cmpResetModels();
        const groups = [...new Set(MODELS.map(m => m.prov))].map(prov => MODELS.filter(m => m.prov === prov).map(modelColor));
        return { stable: before.join() === reordered.join(), distinct: groups.every(g => new Set(g).size === g.length), coloured: before.every(c => c !== "var(--ink-3)" && CSS.supports("color", c)) };
      });
      if (!colours.stable || !colours.distinct || !colours.coloured) bad(`model colours are unstable, duplicate or grey: ${JSON.stringify(colours)}`);
    }
    await p.setViewportSize({ width: 390, height: 844 });
    await selectChart(p, "effcost");
    await p.waitForFunction(() => window.innerWidth === 390 && !!document.querySelector("#c-effcost .effwrap.nar"));
    await p.evaluate(() => { state.cmp.pareto = true; renderEffLines(); });
    const legend = await p.evaluate(async () => {
      const expected = [...document.querySelectorAll("#c-effcost .effnums li")].map(e => e.textContent.trim()), written = [];
      const proto = CanvasRenderingContext2D.prototype, orig = proto.fillText; proto.fillText = function(t, ...a) { written.push(t); return orig.call(this, t, ...a); };
      try { const out = await chartPNG(); return { expected, text: written.join(" "), size: out.blob.size }; } finally { proto.fillText = orig; }
    });
    if (!legend.expected.length || !legend.expected.every(n => legend.text.includes(n)) || !legend.text.includes("On the frontier")) bad(`${theme}: phone PNG omitted its numbered HTML key or frontier`);
    const fits = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector("#chartstage").getBoundingClientRect().right <= innerWidth);
    if (!fits) bad(`${theme}: phone chart workspace overflows`);
    await shot(`phone-effort-${theme}`);
    await p.click(".chartmobile .cmpopen"); await shot(`phone-models-${theme}`);
    await p.keyboard.press("Escape");
    if (await p.locator("#cmp").isVisible()) bad("Escape did not close the model sheet");
    if (withExtra) {
      await p.evaluate(() => { effChange([],true); secGo("index"); });
      if (!(await p.locator("#c-index .empty").isVisible())) bad("the empty-chart regression did not produce an empty filtered chart");
      const empty = await p.evaluate(async () => { const r = await chartPNG(); return { id: r.id, size: r.blob.size }; });
      if (empty.id !== "index" || empty.size < 1000) bad("empty chart export failed");
    }
  } finally { await p.close(); }
};
let rows = 0, asof = "", nm = "";
try {
  enqueue(() => runThemeExports("light", true));
  enqueue(() => runThemeExports("dark", false));
  const mainPromise = (async () => {
  const page = await openPage();
  page.on("pageerror", e => problems.push(`pageerror: ${e.message}`));
  page.on("console", m => { const u = m.location()?.url || ""; if (m.type() === "error" && !ignorable(u)) problems.push(`console: ${m.text()}${u ? ` (${u})` : ""}`); });
  await page.goto(url, { waitUntil: "load" });

  if (!(await page.evaluate(() => document.doctype?.name === "html" && document.compatMode === "CSS1Compat"))) problems.push("the page does not use HTML standards mode");
  if (!(await page.locator('html[lang="en"] head > style').count()) || !(await page.locator("h1").count())) problems.push("the HTML shell lacks English language, head styles, or a main heading");
  const tabs = page.locator(".tabs[role=tablist] .tab:visible");
  const expectedTabs = [
    ["t-board", "Table"],
    ["t-subs", "Plans"],
    ["t-bench", "Benchmarks"]
  ];
  const tabCheck = await tabs.evaluateAll((ts, exp) => ({
    count: ts.length,
    items: ts.map(t => [t.id, t.innerText.trim()]),
    wired: ts.length === exp.length && ts.every((t, i) => {
      const panel = document.getElementById(t.getAttribute("aria-controls"));
      return t.getAttribute("role") === "tab"
        && t.id === exp[i][0]
        && t.innerText.trim() === exp[i][1]
        && panel?.getAttribute("role") === "tabpanel"
        && panel.getAttribute("aria-labelledby") === t.id;
    })
  }), expectedTabs);
  if (!tabCheck.wired) problems.push(`primary tabs do not match Table, Plans and Benchmarks: ${JSON.stringify(tabCheck.items)}`);
  if (await page.locator("#t-src:visible").count()) problems.push("Sources still appears as a visible primary tab (#t-src)");
  if (!await page.isVisible('#t-board[tabindex="0"]') || await page.locator('.tabs [aria-selected="true"]').count()) problems.push("chart landing page needs a keyboard entry to the unselected view tabs");
  await page.locator("#t-board").focus();
  for (const [key, id] of [["ArrowRight", "subs"], ["End", "bench"], ["Home", "board"]]) {
    await page.keyboard.press(key);
    const active = await page.evaluate(id => {
      const t = document.getElementById("t-" + id);
      return document.activeElement === t && t.matches('[aria-selected=true][tabindex="0"]')
        && !!document.querySelector("#p-" + id + ".on")
        && document.querySelectorAll('.tabs [aria-selected=true], .panel.on').length === 2
        && document.querySelectorAll('.tabs [tabindex="0"]').length === 1;
    }, id);
    if (!active) problems.push(`${key} did not activate and focus the ${id} tab`);
  }
  enqueue(async () => {
    const nav = await openSharedPage({ width: 1440, height: 900 });
    try {
    await nav.goto(url);
    await nav.setViewportSize({ width: 1071, height: 900 });
    if (await nav.locator(".chartnav, .tabs").evaluateAll(rows => rows.some(r => r.scrollWidth > r.clientWidth))) problems.push("header clips navigation at 1071px");
    await nav.setViewportSize({ width: 1440, height: 900 });
    await selectChart(nav, "ctx");
    await nav.click("#foot-src");
    await nav.click("#src-back");
    if (!await nav.isVisible("#ch-ctx") || !await nav.isVisible("#foot-src:focus")) problems.push("Sources did not return to the active chart and restore focus");
    for (const [tab, param] of [["board", "board"], ["subs", "subscriptions"], ["bench", "benchmarks"]]) {
      await nav.click("#t-" + tab);
      await nav.reload();
      if (new URL(nav.url()).searchParams.get("tab") !== param || !await nav.isVisible("#p-" + tab + ".on")) {
        problems.push(tab + " did not survive reload");
      }
    }
    const picks = () => nav.locator('#efflist button[aria-pressed="true"]').evaluateAll(rows => rows.map(row => row.dataset.m));
    await selectChart(nav, "effcost");
    const defaults = await picks();
    await nav.click("#t-board");
    await nav.fill("#q", "OpenAI");
    await selectChart(nav, "effcost");
    const narrowed = await picks();
    if (!narrowed.length || narrowed.length >= defaults.length || !new URL(nav.url()).searchParams.get("models")) {
      problems.push("Table search did not write the narrowed chart selection to the URL");
    }
    await nav.click(".cmpreset");
    if (defaults.length !== 12 || JSON.stringify(await picks()) !== JSON.stringify(defaults)) {
      problems.push("chart Reset did not restore the twelve defaults with a Table search active");
    }
    await nav.click("#t-board");
    await selectChart(nav, "effcost");
    await nav.reload();
    if (JSON.stringify(await picks()) !== JSON.stringify(narrowed)) problems.push("filtered chart selection changed on reload");

    await nav.click("#t-board");
    await nav.fill("#q", "");
    await selectChart(nav, "effcost");
    if (JSON.stringify(await picks()) !== JSON.stringify(defaults)) problems.push("clearing Table search after reload did not restore the default chart scope");

    await nav.click("#t-board");
    await nav.fill("#q", "OpenAI");
    await selectChart(nav, "effcost");
    await nav.click("#t-board");
    await nav.fill("#q", "Claude");
    const linked = await nav.waitForFunction(() => {
      const m = new URL(document.querySelector("#chartlinks a").href).searchParams.get("models") || "";
      return m.includes("claude") && !m.includes("gpt");
    }, null, { timeout: 3000 }).then(() => true, () => false);
    if (!linked) problems.push("chart links kept a stale Table search for new-tab opens");
    if (new URL(nav.url()).searchParams.has("models")) problems.push("Table URL carries a chart scope its reload cannot restore");
    await nav.fill("#q", "");

    const hidden = await nav.evaluate(() => EFF_ORDER.join(","));
    for (const [chart, host] of [["efflevel", "#c-efflevel"], ["speedq", "#c-speedq"], ["price", "#quad"], ["ppp", "#ppp"]]) {
      await nav.goto(url + "?chart=" + chart + "&lens=api&hide=" + hidden);
      if (!await nav.isVisible(host + " .empty") || await nav.isVisible(host + " svg")) {
        problems.push(chart + " plotted hidden effort levels");
      }
      if (chart === "speedq" && (await nav.locator("#speedq-front").textContent()).trim()) problems.push("speed frontier retained hidden levels");
    }

    await nav.goto(url + "?chart=index&models=gpt-6-sol");
    const single = () => nav.locator("#c-index").textContent().then(t => t.includes("GPT-6 Sol"));
    if (!await single()) problems.push("single-setting model missing from the Index ranking");
    await nav.goto(url + "?chart=index&models=gpt-6-sol&hide=max");
    if (await single()) problems.push("Index ranking kept a single-setting model at a hidden effort level");

    await nav.goto(url + "?chart=speedq&models=claude-fable-5.2");
    const primary = await nav.evaluate(() => topEff(chartModels()[0]));
    if (!(await nav.locator('#cmpeff [data-e="' + primary + '"]').isVisible())) await nav.click("#cmpeff-menu summary");
    await nav.click('#cmpeff [data-e="' + primary + '"]');
    if (await nav.locator("#c-speedq circle.pt").count() || !await nav.locator("#c-speedq circle.ghost").count()
        || !(await nav.locator("#speedq-front").textContent()).includes("Claude Fable 5.2")) {
      problems.push("speed chart lost its visible secondary measurements or kept the hidden primary");
    }
    } finally { await nav.close(); }
  });

  enqueue(async () => {
    const landing = await openSharedPage({ width: 1440, height: 900 });
    try {
    landing.on("pageerror", e => problems.push(`landing pageerror: ${e.message}`));
    landing.on("console", m => { if (m.type() === "error" && !ignorable(m.location()?.url || "")) problems.push(`landing console: ${m.text()}`); });
    await landing.goto(url);
    const state = await landing.evaluate(() => {
      window.workspaceMarker = 1;
      const visible = e => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden";
      return { stage: !!document.querySelector("#ch-effcost:not([hidden]) svg"), rail: visible(document.querySelector("#effq")),
        series: document.querySelectorAll("#c-effcost .effg").length, height: document.documentElement.scrollHeight,
        viewport: innerHeight, prose: [...document.querySelectorAll("p,.sub,[role=note]")].filter(e=>visible(e)&&e.textContent.trim().split(/\s+/).length>12).map(e=>e.textContent) };
    });
    if (!state.stage || !state.rail || state.series < 8 || state.height > state.viewport || state.prose.length) problems.push(`unexpected landing layout: ${JSON.stringify(state)}`);
    const pick = landing.locator('#efflist button[aria-pressed="true"]:visible').first();
    const name = await pick.getAttribute("data-m");
    const row = landing.locator(`#efflist button[data-m="${name}"]`);
    const series = landing.locator(`#c-effcost .effg[data-m="${name}"]`);
    await row.hover();
    if (!(await series.evaluate(e=>e.classList.contains("on")))) problems.push("hovering the rail did not highlight the model");
    await row.click();
    if (await series.count() || !landing.url().includes("models=")) problems.push("rail removal did not update the chart and URL");
    await row.hover();
    if (await landing.locator("#c-effcost .effsvg.hl").count()) problems.push("an unplotted model dims the chart");
    await row.press("Enter");
    if (await series.count() !== 1) problems.push("keyboard model toggle did not restore the series");
    await selectChart(landing,"speed");
    if (!(await landing.isVisible("#c-speed svg")) || !landing.url().includes("chart=speed") || !(await landing.evaluate(() => window.workspaceMarker))) problems.push("chart navigation did not update in place");
    await landing.goto(url+"?chart=nonsense");
    if (!await landing.isVisible("#c-effcost svg")) problems.push("unknown chart did not fall back to cost by effort");
    } finally { await landing.close(); }
  });

  rows = await page.locator("#board tbody tr[data-m]").count();
  if (!rows) problems.push("Board table has no rows");
  {
    const name = "Qwen4 35B A3B", row = `#board tbody tr[data-m="${name}"]`;
    if (!(await page.locator(row).isVisible())) problems.push(`${name} is missing from the default Board`);
    enqueue(async () => {
      const aged = await openSharedPage();
      try {
        const fixture = html.replace("const ARCHIVE=", `{
          const name=${JSON.stringify(name)}, model=MODELS.find(m=>m.name===name);
          model.rel="2000-01-01";
          delete model.s.aaii;
          PLANS.forEach(p=>delete p.models[name]);
        }\nconst ARCHIVE=`);
        await aged.route(url+"?tab=board", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: fixture }));
        await aged.goto(url+"?tab=board", { waitUntil: "load" });
        const kept = await aged.evaluate(n => {
          const m = byName[n];
          return m?.rel === "2000-01-01" && val(m, "aaii") == null && !PLANS.some(p => Object.hasOwn(p.models, n)) && !ARCHIVE.has(n);
        }, name);
        if (!kept || !(await aged.locator(row).isVisible())) problems.push(`${name} is not kept on the default Board by its pin alone`);
      } finally { await aged.close(); }
    });
  }
  asof = await page.textContent("#asof"); nm = await page.textContent("#nmodels");
  if (asof !== ASOF) problems.push(`Sources ASOF "${asof}" ≠ "${ASOF}"`);
  if (+nm !== nModels) problems.push(`Sources model count ${nm} ≠ ${nModels}`);
  if (!(await page.locator("footer.foot").count())) problems.push("footer is missing");
  const numeric = await page.evaluate(() => {
    const saved = { lens: state.lens, sort: state.sort, dir: state.dir }, bad = [];
    try {
      for (const lens of ["sub", "api"]) {
        state.lens = lens; renderBoard(MODELS);
        const cols = boardCols();
        for (const tr of document.querySelectorAll("#board tbody tr[data-m]")) {
          const m = byName[tr.dataset.m];
          cols.forEach((k, i) => {
            if (k === "plan") return;
            const cell = tr.children[i + 2], want = fmt(val(m, k), BENCH[k].f);
            if (cell.firstChild?.textContent !== want || cell.classList.contains("na") !== (val(m, k) == null)) bad.push(`${lens}: ${m.name} ${k} is not ${want}`);
          });
        }
        if (lens === "api") {
          const row = [...document.querySelectorAll("#board tbody tr[data-m]")].find(r => r.dataset.m === "Command A+");
          if (row?.children[cols.indexOf("price") + 2]?.textContent !== "$0.00") bad.push("Command A+ zero API blend is not $0.00");
        }
      }
      for (const [f, want] of [["usd2", "$0.00"], ["pct", "0.0%"], ["n0", "0"], ["n1", "0.0"]]) if (fmt(0, f) !== want) bad.push(`zero ${f} is not ${want}`);
      const holder = document.createElement("div"); holder.innerHTML = listPrice(byName["Command A+"]);
      const prices = [...holder.querySelectorAll(".dline .v")].map(e => e.textContent);
      if (prices.join("|") !== "$0.00|$0.00|—") bad.push(`Command A+ input/output/cache: ${prices.join("|")}`);
      const ling = byName["Ling-3.2-air"];
      if (!ling || listPrice(ling) || ["price", "costTask", "speed", "ttft"].some(k => val(ling, k) != null)) bad.push("Ling has manufactured price, cost or performance");
      if (!ling || val(ling, "aaii") !== 23.4 || val(ling, "aaii501") != null || EFFORT["Ling-3.2-air"] || effCands().includes(ling)) bad.push("Ling-3.2-air v5.0.2 or effort boundary broke");
      const ernie = byName["ERNIE 5.5 Flash Preview"];
      if (!ernie || val(ernie, "aaii") !== 31.3 || val(ernie, "costTask") !== 1.14 || val(ernie, "aaii501") != null || !EFFORT["ERNIE 5.5 Flash Preview"]) bad.push("ERNIE 5.5 Flash Preview did not join unified v5.0.2 cohort");
      const astra = byName["GPT-6.3 Astra"];
      if (!astra || val(astra, "aaii") !== 64 || val(astra, "costTask") !== 6.13 || val(astra, "aaii501") != null || (EFFORT["GPT-6.3 Astra"] || []).length !== 6 || !effPreset("default").includes("GPT-6.3 Astra")) bad.push("GPT-6.3 Astra missing from unified v5.0.2 cohort or default effort picks");
      for (const pid of ["chatgpt-plus", "chatgpt-pro100", "chatgpt-pro200", "chatgpt-pro500"]) {
        const b = planBest(PLANS.find(p => p.id === pid));
        if (!b || b.m.name !== "GPT-6.3 Astra" || b.r.aaii !== 64) bad.push(`${pid} did not reach GPT-6.3 Astra at 64`);
      }
      if (BENCH.aaii502 || BENCH.costTask502 || !BENCH.aaii501?.arch) bad.push("v5.0.1 archive / v5.0.2 unified benchmark metadata is wrong");
    } finally { Object.assign(state, saved); render(); }
    return bad;
  });
  problems.push(...numeric.map(m => "numeric/version regression: " + m));
  const boardNames = () => page.locator("#board tbody tr[data-m]").evaluateAll(rs => rs.map(r => r.dataset.m));
  {
    const bad = m => problems.push("Board comparison: " + m);
    const picks = page.locator("#comparison .comparemodel"), boxes = page.locator("#board .comparecheck");
    const names = await boardNames();
    if ((await picks.allTextContents()).join() !== names.slice(0, 5).join()) bad("default graph does not follow rankings");
    await page.selectOption("#comparelimit", "3");
    if (await picks.count() !== 3 || await page.locator("#comparison .meter:visible").count() !== 9) bad("Top 3 did not show three metrics per model");
    await boxes.first().press("Space");
    await page.fill("#q", names[1]);
    await page.locator(`#board tr[data-m="${names[1]}"] .comparecheck`).check();
    const selected = await page.locator("#comparison [data-remove]").evaluateAll(bs => bs.map(b => b.dataset.remove));
    if (selected.join() !== names.slice(0, 2).join() || await page.locator("#board .det").count()) bad("search lost a selection or checking a model opened its details");
    await page.selectOption('#comparison [data-metric="0"]', "ctx");
    const correct = await page.locator("#comparison .compareline:not(.metrichead)").evaluateAll(lines => lines.every(line => {
      const m = byName[line.querySelector("button").dataset.remove], bar = line.querySelector(".meter"), v = val(m, "ctx");
      return bar.textContent === fmt(v, "ctx") && (v == null ? !bar.querySelector("i") : !!bar.querySelector(".q.ven"));
    }));
    if (!correct) bad("context values or vendor markers do not match model data");
    await page.click("#comparetog");
    if (await page.isVisible("#comparison")) bad("collapse did not hide the graph");
    await page.click("#jumpcompare");
    await page.locator("#comparison [data-remove]").first().click();
    if (await picks.count() !== 1) bad("remove did not update the comparison");
    await page.click("#clearcompare");
    await page.fill("#q", "");
    if (await picks.count() !== 3 || await page.locator(".comparecheck:checked").count()) bad("clear did not restore Top 3");
    await page.selectOption('#comparison [data-metric="0"]', "aaii");
    await page.selectOption("#comparelimit", "5");
    await page.click("#picktog");
    if (!(await page.locator("#picks .pick").first().isVisible())) bad("Top picks did not expand");
    await page.click("#picktog");
  }
  await page.fill("#q", "OpenAI");
  const openai = await boardNames();
  await page.fill("#q", "OpenAI ");
  if (!openai.length || JSON.stringify(await boardNames()) !== JSON.stringify(openai)) problems.push("trailing space changed the OpenAI search results");
  const previous = await page.evaluate(() => MODELS.find(m => m.tier === "legacy" && !ARCHIVE.has(m.name))?.name);
  if (!previous) problems.push("no non-archived Previous gen model to test");
  else {
    await page.fill("#q", previous);
    if ((await boardNames()).includes(previous) || !/match(es)? in previous-generation models/.test(await page.textContent("#archnote"))) problems.push("the Board search did not identify the hidden Previous gen match");
    if (await page.locator("#legbtn").count()) {
      await page.click("#legbtn");
      if (!(await boardNames()).includes(previous)) problems.push("Show previous gen did not reveal the searched model");
      await page.locator("#tierchips").getByRole("button", { name: "Previous gen", exact: true }).click();
    }
  }
  await page.fill("#q", "");
  {
    const nArch = await page.evaluate(() => ARCHIVE.size);
    const planned = await page.evaluate(() => PLANS.flatMap(p => Object.keys(p.models)).filter(n => ARCHIVE.has(n)));
    if (planned.length) problems.push(`models a plan includes are archived: ${planned.join(", ")}`);
    if (nArch) {
      if (await page.locator("#board tbody tr[data-m]").evaluateAll(trs => trs.some(t => ARCHIVE.has(t.dataset.m)))) problems.push("archived models show on the default Board");
      await page.click("#archbtn");
      const shownAll = await page.locator("#board tbody tr[data-m]").evaluateAll(trs => trs.filter(t => ARCHIVE.has(t.dataset.m)).length);
      if (shownAll !== nArch) problems.push(`Show the Archive brought back ${shownAll} of ${nArch} archived models`);
      await page.click("#archbtn");
      if ((await page.locator("#board tbody tr[data-m]").count()) !== rows) problems.push("Hide the Archive did not restore the default Board");
      const arch1 = await page.evaluate(() => [...ARCHIVE][0]);
      await page.fill("#q", arch1);
      if (!/match(es)? in archived models/.test(await page.textContent("#archnote"))) problems.push(`searching "${arch1}" does not point to the archived match`);
      await page.fill("#q", "");
    }
  }
  {
    const lower = await page.evaluate(() => MODELS.filter(m => m.tier !== "archive" && val(m, "aaii") != null).map(m => { const p = cheapPlan(m.name), q = p && planReach(p, m); return q && q.r.aaii < val(m, "aaii") ? [m.name, q.r.aaii] : null; }).filter(Boolean)[0]);
    if (lower) {
      const cell = await page.locator(`#board tbody tr[data-m="${lower[0]}"] .pl.reach`).textContent().catch(() => "");
      if (!cell.includes(`Index ${lower[1]}`)) problems.push(`${lower[0]}'s plan cell does not say its plan reaches Index ${lower[1]}`);
    }
  }
  {
    const first = page.locator("#board tbody tr[data-m] .rowbtn").first(), name = await page.locator("#board tbody tr[data-m]").first().getAttribute("data-m");
    await first.focus(); await page.keyboard.press("Enter");
    if (!(await page.locator("#board tbody tr.det").count())) problems.push("Enter on a model name did not open its details");
    if ((await page.evaluate(() => document.activeElement?.closest("tr")?.dataset.m)) !== name) problems.push("focus left the model name after opening its details");
    if ((await page.locator(`#board tbody tr[data-m="${name}"] .rowbtn`).getAttribute("aria-expanded")) !== "true") problems.push("the opened row's button is not aria-expanded");
    await page.keyboard.press("Enter");
    await page.locator('#board thead th[data-k="name"] .thbtn').focus(); await page.keyboard.press("Enter");
    if ((await page.locator('#board thead th[data-k="name"]').getAttribute("aria-sort")) !== "ascending") problems.push("Enter on the Model heading did not sort by name");
    if ((await page.evaluate(() => document.activeElement?.closest("th")?.dataset.k)) !== "name") problems.push("focus left the heading after sorting");
    await page.evaluate(() => { state.sort = "aaii"; state.dir = -1; render(); });
  }
  {
    await page.click('.tab[data-p="bench"]');
    if (await page.locator("#heatmap").isVisible()) {
      const hrows = await page.locator("#heatmap tbody tr").count();
      const hcols = await page.locator("#heatmap thead th").count();
      if (!hrows || hcols < 2) problems.push(`Benchmarks #heatmap is incomplete (${hrows} rows, ${hcols} columns)`);
      await page.click('[data-hm-group="all"]');
      const heatErrors = await page.evaluate(() => {
        const errors = [], rows = filtered(), table = document.querySelector("#hm-table");
        const keys = [...table.querySelectorAll("th.hm-b")].map(th => th.dataset.k);
        if (keys.length !== new Set(keys).size || rows.length !== table.tBodies[0].rows.length) errors.push("duplicate columns or missing rows");
        for (const k of keys) {
          const values = rows.map(m => m.s[k]?.[0]).filter(v => v != null);
          const min = Math.min(...values), max = Math.max(...values);
          for (const td of table.querySelectorAll(`td[data-k="${k}"]`)) {
            const sc = byName[td.parentElement.dataset.m].s[k];
            if (!sc) {
              if (td.textContent !== "—" || td.hasAttribute("data-raw")) errors.push(`${k}: missing value`);
              continue;
            }
            const [v, q] = sc, ratio = min === max ? .5 : (BENCH[k].hi ? v - min : max - v) / (max - min);
            if (+td.dataset.raw !== v || td.dataset.q !== q || td.dataset.heat !== ratio.toFixed(3)) errors.push(`${k}: measurement, provenance or direction`);
          }
        }
        return [...new Set(errors)];
      });
      if (heatErrors.length) problems.push(`Heatmap: ${heatErrors.join(", ")}`);
      await page.click('[data-hm-group="headline"]');
      await page.click('[data-hm-sort="ttft"]');
      const times = await page.locator('td.hm-c[data-k="ttft"]').evaluateAll(cells => cells.map(c => c.hasAttribute("data-raw") ? +c.dataset.raw : Infinity));
      if (!times.length || times.some((t, i) => i && times[i - 1] > t)) problems.push("Heatmap latency must sort lowest first with gaps last");
      await page.locator("#heatmap td[tabindex='0']").focus();
      await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowDown");
      if (!(await page.evaluate(() => document.activeElement.cellIndex === 2 && document.activeElement.parentElement.sectionRowIndex === 1))) problems.push("Heatmap arrow navigation failed");
      await page.click('[data-bench-rank="ttft"]');
      if (!(await page.locator("#bench-card-ttft:focus svg").isVisible())) problems.push("Heatmap did not open and focus the latency ranking");
      if (await page.locator("#benchranks .card:visible").count() !== 1 || await page.isVisible("#coverage")) problems.push("Heatmap drill-down did not isolate one ranking");
      await page.click("#heatview"); await page.click('[data-hm-group="key"]');
    } else problems.push("Benchmarks did not show #heatmap by default");
    if (await page.locator("#rankview").count()) {
      await page.click("#rankview");
      if (await page.locator("#heatmap").isVisible()) problems.push("#rankview did not hide #heatmap");
    } else problems.push("Benchmarks has no #rankview button");
    if (!(await page.locator("#benchhost .card").count())) problems.push("Benchmarks rankings rendered no cards");
    if (!(await page.locator('#benchhost [data-bench-bars="aaii"] svg').first().isVisible())) problems.push("Benchmarks rankings did not show the Index bar chart");
    await page.locator("#benchhost .covbtn").first().focus(); await page.keyboard.press("Enter");
    if (!(await page.locator("#benchhost .covdet li").count())) problems.push("Enter on a coverage-grid model listed no scores");
    if (!(await page.evaluate(() => document.activeElement?.classList.contains("covbtn")))) problems.push("focus left the coverage-grid model after opening it");
    await page.keyboard.press("Enter");
    const versionCharts = await page.evaluate(() => {
      const saved = new Set(state.tiers);
      const arch = document.querySelector("#benchhost .archive");
      const wasOpen = arch?.open;
      try {
        state.tiers.add("archive"); renderBench(MODELS.filter(passes));
        if (!document.querySelector('#benchhost [data-bench-bars="aaii"]') && document.querySelector("#rankview")) document.querySelector("#rankview").click();
        const nextArch = document.querySelector("#benchhost .archive");
        if (nextArch && !nextArch.open) { nextArch.open = true; nextArch.dispatchEvent(new Event("toggle")); }
        const names = k => [...document.querySelectorAll(`#benchhost [data-bench-bars="${k}"] rect[role="img"]`)].map(e => e.getAttribute("aria-label"));
        return { current: names("aaii"), archived501: names("aaii501") };
      } finally {
        state.tiers = saved;
        renderBench(MODELS.filter(passes));
        const curArch = document.querySelector("#benchhost .archive");
        if (curArch) curArch.open = !!wasOpen;
      }
    });
    for (const [name, score] of [["Claude Fable 5.2", "64.8"], ["GPT-6.3 Astra", "64"], ["Gemini 4 Neon", "61.5"], ["GPT-6.2 Sol", "57.3"]]) {
      if (!versionCharts.current.some(s => s.startsWith(`${name}, ${score}, Independently run`))) problems.push(`${name} is missing from the unified v5.0.2 Index chart`);
    }
    if (!versionCharts.archived501.some(s => s.startsWith("Claude Fable 5.2, 65, Independently run"))) problems.push("archived v5.0.1 chart lost Claude Fable 5.2");
    for (const name of ["GPT-6.3 Astra", "MiniMax M4", "ERNIE 5.5 Flash Preview", "Ling-3.2-air"]) {
      if (versionCharts.archived501.some(s => s.startsWith(name + ","))) problems.push(`${name} leaked into archived v5.0.1 chart`);
    }
    if (await page.locator("#heatview").count()) {
      await page.locator("#heatview").focus(); await page.keyboard.press("Enter");
      if (!(await page.locator("#heatmap").isVisible())) problems.push("#heatview did not return to #heatmap");
      if (await page.locator('#benchhost [data-bench-bars="aaii"]').first().isVisible()) problems.push("#heatview left rankings visible");
    } else problems.push("Benchmarks has no #heatview button");
    await page.click('.tab[data-p="board"]');
  }
  {
    await page.evaluate(() => scrollTo(0, 2500));
    await page.click('.tab[data-p="subs"]');
    if (await page.locator("#q").isVisible()) problems.push("the model search shows on the Subscriptions tab, where it filters nothing");
    if (!(await page.locator("#sbpickb").isVisible()) || await page.locator(".rail").isVisible()) problems.push("Subscriptions must show My plans without the Board filter bar");
    const top = await page.evaluate(() => document.querySelector("#p-subs").getBoundingClientRect().top);
    if (top < 0) problems.push(`the Subscriptions tab opened ${Math.round(-top)}px below its top`);
    await page.click("#foot-src");
    if (!(await page.locator("#p-src.on").isVisible())) problems.push("#foot-src did not open the Sources view");
    if (await page.locator(".rail").isVisible()) problems.push("the filter bar shows on the Sources view");
    for (const id of ["srclist-h", "planlist-h"]) if (!(await page.locator(`.jumps a[href="#${id}"]`).count()) || !(await page.locator(`#${id}`).count())) problems.push(`Sources has no working jump link to #${id}`);
    enqueue(async () => {
      const srcDeep = await openSharedPage();
      try {
        await srcDeep.goto(url + "?tab=sources", { waitUntil: "load" });
        if (!(await srcDeep.locator("#p-src.on").isVisible()) || await srcDeep.locator(".rail").isVisible()) problems.push("?tab=sources did not open Sources cleanly");
      } finally { await srcDeep.close(); }
    });
    await page.click('.tab[data-p="board"]');
    if (!(await page.locator("#q").isVisible())) problems.push("the model search did not come back on Overview");
  }

  await page.locator("#board tbody tr[data-m]").first().click();
  if (!(await page.locator("#board .detbox").count())) problems.push("clicking a row did not open its detail panel");

  for (const t of ["quad", "subs", "bench", "board"]) {
    if (t === "quad") await selectChart(page, "effcost");
    else await page.click(`.tab[data-p="${t}"]`);
    const on = await page.locator(`#p-${t}.on`).count();
    if (!on) problems.push(`tab ${t} did not open`);
  }
  if (!(await page.locator("#c-effcost svg").count())) problems.push("Chart workspace rendered no cost by effort chart");
  if (await page.locator('#caveats, #caveats-h, a[href="#caveats-h"], .warnbox').count() || /caveats/i.test(await page.textContent("#foot-src"))) problems.push("Caveats still appear in the UI");
  if (!(await page.locator("#planlist .srccard").count())) problems.push("Sources view rendered no subscription plan sources");
  const sourceCount = await page.evaluate(() => Object.keys(BENCH).length);
  if ((await page.locator("#srclist .srccard").count()) !== sourceCount) problems.push(`Sources does not list all ${sourceCount} benchmarks`);

  {
    const bad = m => problems.push("subscriptions: " + m);
    const pressed = (s, v) => page.getAttribute(s, "aria-pressed").then(a => a === v);
    await page.click('.tab[data-p="subs"]');
    if ((await page.locator("#plantab tbody tr[data-plan]").count()) !== nPlans) bad(`plan table does not have ${nPlans} rows`);
    if ((await page.locator("#sbpick .chip").count()) !== nPlans) bad(`plan picker does not have ${nPlans} chips`);
    for (const c of ["#c-sbladder", "#c-sbuse", "#c-sbtier"]) if (!(await page.locator(`${c} svg`).count())) bad(`${c} drew no chart`);
    if (!(await page.locator("#c-sbladder .frontline").count())) bad("the plan chart has no Pareto frontier");
    if (await page.locator("#c-sbladder .ring").count()) bad("the plan chart rings a plan as yours before any plan is picked");
    if (!(await page.locator("#c-sbuse .frontline").count())) bad("the model-and-effort chart has no Pareto frontier");
    if (!(await page.textContent("#sbuse-front")).includes("→")) bad("the model-and-effort chart lists no frontier settings");
    const each = await page.evaluate(() => PLANS.map(p => { state.subPlan = p.id; renderUse();
      return document.querySelector("#c-sbuse svg") || document.querySelector("#c-sbuse .empty") ? null : p.id; }).filter(Boolean));
    if (each.length) bad(`these plans drew neither a chart nor a notice: ${each.join(", ")}`);
    await page.evaluate(() => { state.subPlan = null; renderUse(); });
    if ((await page.locator("#sbcards .sb-card").count()) !== 3) bad("the ≤$20 budget does not show three answer cards");
    const winAt = async c => { await page.click(`#sbbudget [data-cap="${c}"]`); return +(await page.textContent("#sbcards .sb-card.win .sb-ix b")); };
    const w20 = await winAt(20), wAny = await winAt("Infinity");
    if (!(wAny >= w20)) bad(`the Any budget's winner (Index ${wAny}) scores below the ≤$20 winner (${w20})`);
    if (!page.url().includes("budget=any")) bad("the budget is not in the URL");
    await page.click('#sbbudget [data-cap="20"]');
    const cmpIds = await page.$$eval("#sbcards [data-sbcmp]", bs => bs.slice(0, 2).map(b => b.dataset.sbcmp));
    await page.click(`#sbcards [data-sbcmp="${cmpIds[0]}"]`);
    if (!(await page.locator("#sbgo").evaluate(b => {
      const s = getComputedStyle(b);
      return b.disabled && (+s.opacity < 1 || s.cursor === "not-allowed");
    }))) bad("the disabled Compare button has no disabled styling");
    await page.click(`#sbcards [data-sbcmp="${cmpIds[1]}"]`);
    if (!(await page.locator("#sbtray").isVisible())) bad("picking two plans to compare shows no compare tray");
    await page.click("#sbgo");
    if (!(await page.locator("#sbsheet").isVisible())) bad("the compare sheet did not open");
    if ((await page.locator("#sbgrid .gh").count()) !== 2) bad("the compare sheet does not show the two plans");
    if (!(await page.locator("#sbgrid .sb-eff i").count())) bad("the compare sheet draws no effort levels");
    await page.keyboard.press("Shift+Tab");
    if (!(await page.isVisible("#sbgrid .gmore summary:focus"))) bad("Shift+Tab from Close did not reach collapsed limits");
    await page.keyboard.press("Tab");
    if (!(await page.isVisible("#sbclose:focus"))) bad("Tab from the collapsed limits did not return to Close");
    await page.keyboard.press("Escape");
    if (await page.locator("#sbsheet").isVisible()) bad("Escape did not close the compare sheet");
    await page.click("#sbgo");
    await page.evaluate(() => document.querySelector('.tab[data-p="board"]').click());
    if (await page.evaluate(() => !document.querySelector("#sbsheet").hidden)) bad("switching tabs left the compare sheet open");
    await page.click('.tab[data-p="subs"]');
    await page.click("#sbclr");
    if (await page.locator("#sbtray").isVisible()) bad("clearing the comparison left the tray up");
    await page.click("#sbmore");
    if ((await page.locator("#sbshort .sb-row").count()) + 3 !== await page.evaluate(() => subShort().length)) bad("expanded budget shortlist is incomplete");
    await page.click("#sbmore");
    if (await page.locator("#sbshort .sb-row").count()) bad("shortlist did not collapse");
    await page.click("#sball");
    if (await page.locator("#plantab [data-sbcmp]").count() !== nPlans) bad("not every tier can be compared");
    const [firstTier, otherTier] = await page.evaluate(() => {
      const pick = subShort().slice(0, 3).find(p => PLANS.some(t => t.fam === p.fam && t !== p));
      return [pick.id, PLANS.find(t => t.fam === pick.fam && t !== pick).id];
    });
    for (const id of [firstTier, otherTier]) await page.locator(`#plantab [data-sbcmp="${id}"]`).press("Enter");
    if (await page.locator("#plantab .det").count() || !await pressed(`#sbcards [data-sbcmp="${firstTier}"]`, "true")) bad("table comparison opened a row or failed to sync with the shortlist");
    await page.click("#sbgo");
    const tierNames = await page.locator("#sbgrid .gh").evaluateAll(hs => hs.map(h => h.firstChild.textContent));
    const expected = await page.evaluate(ids => PLANS.filter(p => ids.includes(p.id)).map(planName), [firstTier, otherTier]);
    if (tierNames.join() !== expected.join()) bad("comparison did not include both tiers of the same product");
    await page.keyboard.press("Escape");
    await page.click("#sbclr");
    if (await page.locator('[data-sbcmp][aria-pressed="true"]').count()) bad("clearing the tray left a selected tier");
    const head = page.locator('#plantab th[data-k="idx"]');
    await head.locator(".thbtn").press("Enter");
    if (await head.getAttribute("aria-sort") !== "descending" || !(await head.locator(".thbtn").evaluate(b => document.activeElement === b))) bad("Enter did not sort plans by Index and retain focus");
    const first = page.locator("#plantab tbody tr[data-plan]").first(), pid = await first.getAttribute("data-plan");
    const planRow = page.locator(`#plantab tr[data-plan="${pid}"]`);
    await planRow.locator(".rowbtn").press("Enter");
    if (await planRow.locator(".rowbtn").getAttribute("aria-expanded") !== "true" || !(await planRow.locator(".rowbtn").evaluate(b => document.activeElement === b))) bad("Enter did not expand the plan row and retain focus");
    const href = await page.locator("#plantab .detbox .dsrc a").getAttribute("href").catch(() => null);
    if (!href || !href.startsWith("https://")) bad("an opened plan row shows no source link");
    await planRow.locator(".rowbtn").press("Enter");
    if (await planRow.locator(".rowbtn").getAttribute("aria-expanded") !== "false") bad("Enter did not collapse the plan row");
    const have = planRow.locator(".have");
    for (const on of ["true", "false"]) {
      await have.press("Enter");
      if (await have.getAttribute("aria-pressed") !== on || !(await have.evaluate(b => document.activeElement === b))) bad("toggling a plan with the keyboard did not update its button and retain focus");
    }
    await page.click("#sbpickb");
    await page.click(`#sbpick [data-plan="${pid}"]`);
    if (!(await pressed(`#sbpick [data-plan="${pid}"]`, "true"))) bad("a picked plan chip is not pressed");
    if (!page.url().includes(`plans=${pid}`)) bad(`picking a plan did not put plans=${pid} in the URL`);
    if (!(await page.textContent("#sbsum")).includes("a month")) bad("the summary does not total the picked plans");
    const nIn = await page.evaluate(id => Object.keys(PLANS.find(p => p.id === id).models).length, pid);
    await page.click('.tab[data-p="board"]');
    if (!(await page.locator("#board thead th[data-k='plan']").count())) bad("the Board has no plan column under the subscription lens");
    if (!(await page.locator("#board .mine").count())) bad("the Board marks no model as in the picked plan");
    await page.evaluate(() => { state.tiers = new Set(["frontier", "challenger", "legacy"]); });
    await page.click("#minechip");
    const shown = +(await page.textContent("#shown"));
    if (shown !== nIn) bad(`In my plans shows ${shown} models, the plan has ${nIn}`);
    if (!page.url().includes("mine=1")) bad("the In my plans filter is not in the URL");
    const outside = await page.evaluate(id => MODELS.find(m => m.tier !== "legacy" && !(m.name in PLANS.find(p => p.id === id).models)).name, pid);
    await page.evaluate(n => openModel(n), outside);
    if (page.url().includes("mine=1")) bad("opening a model outside the picked plans cleared the filter but left mine=1 in the URL");
    await page.click("#minechip");
    if (!page.url().includes("mine=1")) bad("the In my plans filter is not in the URL after it is turned back on");
    await page.click("#minechip");
    await page.evaluate(() => { state.tiers = new Set(["frontier", "challenger"]); render(); });
    enqueue(async () => {
      const again = await openPage();
      try {
        await again.goto(url + `?tab=subscriptions&budget=&plans=${pid},not-a-plan&plan=muse-power`, { waitUntil: "load" });
        if ((await again.evaluate(() => [...state.mine].join())) !== pid) bad("a link's plans= did not restore the picked plans, or kept an unknown id");
        if ((await again.inputValue("#sbplan")) !== "muse-power") bad("a link's plan= did not select that plan");
        if (await again.getAttribute('#sbbudget [data-cap="20"]', "aria-pressed") !== "true") bad("empty budget= did not retain the default budget");
        const legend = await again.evaluate(() => {
          const plan = PLANS.find(p => p.id === "muse-power");
          const expected = [...new Set(planPts(plan).filter(q => q.r.cost > 0).map(q => q.m.name))].sort();
          const shown = [...document.querySelectorAll("#sbmodels > span")].map(e => e.textContent).sort();
          return expected.length && !expected.includes("Muse Wonder Full") && shown.join("|") === expected.join("|");
        });
        if (!legend) bad("the usage chart legend does not match the models with measured cost");
      } finally { await again.close(); }
    });
    const basePageUrl = page.url().replace(/[?#].*$/, "");
    for (const old of ["?tab=charts&chart=price", "#ch-ppp"]) enqueue(async () => {
      const o = await openSharedPage();
      try {
        await o.goto(basePageUrl + old, { waitUntil: "load" });
        if (!(await o.locator("#ch-" + old.replace(/.*[=-]/, "")).isVisible())) bad(`the older link ${old} opens with its chart hidden`);
      } finally { await o.close(); }
    });
    await page.click('#lens [data-v="api"]');
    if (!(await page.locator("#board thead th[data-k='price']").count()) || (await page.locator("#board thead th[data-k='plan']").count())) bad("the API lens does not swap the plan column for the blended price");
    if (!page.url().includes("lens=api")) bad("the API lens is not in the URL");
    const tied = await page.evaluate(() => {
      const candidates = MODELS.filter(m => !["legacy", "archive"].includes(m.tier) && m.s.aaii && m.s.price);
      const low = candidates[0], high = candidates.find(m => m.name.localeCompare(low.name) > 0);
      if (!high) return false;
      const top = Math.max(...MODELS.map(m => val(m, "aaii") ?? 0));
      const saved = [low, high].map(m => [m.s.aaii, m.s.price]);
      try {
        for (const [i, m] of [low, high].entries()) {
          m.s.aaii = [top + i + 1, "ind"];
          m.s.price = [0, "ven"];
        }
        renderPicks();
        return [...document.querySelectorAll("#picks .pick")].find(b => b.querySelector(".pl").textContent === "Near the top for less")?.dataset.m === high.name;
      } finally {
        [low, high].forEach((m, i) => { [m.s.aaii, m.s.price] = saved[i]; });
        renderPicks();
      }
    });
    if (!tied) bad("the API Board's value pick did not prefer the higher Index at equal prices");
    const coding = await page.locator("#picks .pick").filter({ hasText: "Coding & agents" }).getAttribute("title");
    if (!coding || /vendor-run/i.test(coding)) bad("the API Board's Coding & agents tooltip misstates provenance");
    await selectChart(page, "effcost");
    if (await page.locator("#chartlinks").count()) {
      for (const c of ["price", "blend", "ppp"]) {
        await selectChart(page, c);
        if (!(await page.locator("#ch-" + c).isVisible())) bad(`${c} cannot be selected under the API lens`);
        if ((await page.locator('#chartstage > .card:visible').count()) !== 1) bad("more than one chart is visible");
      }
      await selectChart(page, "ppp");
      if (!page.url().includes("chart=ppp")) bad("selecting Price of a point did not put chart=ppp in the URL");
    } else await selectChart(page, "ppp");
    const afterLens = await page.evaluate(() => { document.querySelector('#lens [data-v="sub"]').click(); return location.search; });
    if (API_CHARTS.includes(new URL(afterLens, page.url()).searchParams.get("chart"))) bad(`switching to the subscription lens left an API-only chart in the URL: ${afterLens}`);
    for (const c of API_CHARTS.map(id => `#ch-${id}`)) if (await page.locator(c).isVisible()) bad(`${c} is shown under the subscription lens`);
    if (await page.locator("#chartlinks").count()) {
      const apiLocked = await page.evaluate(apiIds => {
        const opts = [...document.querySelectorAll("[data-chart]")];
        const locked = apiIds.every(id => { const o = opts.find(x => x.dataset.chart === id); return !o || o.disabled || o.hidden; });
        const kept = ["index", "effcost", "ctx", "tasktokens"].every(id => { const o = opts.find(x => x.dataset.chart === id); return o && !o.disabled && !o.hidden; });
        return { locked, kept, value: document.querySelector("[data-chart][aria-current]")?.dataset.chart };
      }, API_CHARTS);
      if (!apiLocked.locked || !apiLocked.kept || API_CHARTS.includes(apiLocked.value)) bad(`Chart navigation did not hide API links under subscription lens: ${JSON.stringify(apiLocked)}`);
    }
    if (!(await page.locator('#cmpgroups [data-g="mine"]').count())) bad("the effort charts offer no My plans group once a plan is picked");
    await page.evaluate(id => { planToggle(id); try { localStorage.removeItem("fb-plans"); localStorage.removeItem("fb-lens"); } catch (e) {} }, pid);
    await page.click('.tab[data-p="board"]');
    if (/plans=|lens=|mine=/.test(page.url())) bad(`clearing the plans left "${page.url().split("?")[1] || ""}" in the URL`);
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await selectChart(page, "effcost");
  await page.click("#show-all-models");
  const ctxSelected = await selectChart(page, "ctx");
  const ctxGrp = await page.evaluate(() => {
    const cur = chartModels().filter(m => val(m, "ctx") > 0);
    const byRaw = new Map();
    for (const m of cur) { const v = val(m, "ctx"); byRaw.set(v, (byRaw.get(v) || 0) + 1); }
    const expected = [...byRaw.entries()].filter(([, n]) => n >= 3).map(([v]) => v).sort((a, b) => b - a);
    const actual = [...document.querySelectorAll("#c-ctx [data-grp]")].map(g => +g.dataset.grp).sort((a, b) => b - a);
    const colliding = expected.filter(v => expected.some(w => w !== v && fmt(w, "ctx") === fmt(v, "ctx")));
    const countsOk = [...document.querySelectorAll("#c-ctx [data-grp]")].every(g => {
      const v = +g.dataset.grp, txt = (g.getAttribute("aria-label") || "") + " " + (g.textContent || "");
      return txt.includes(`${byRaw.get(v)} models`);
    });
    return { expected, actual, colliding, countsOk };
  });
  if (ctxGrp.colliding.length < 2) problems.push("context grouping test expects at least two distinct raw context sizes sharing a formatted label");
  if (ctxGrp.actual.join() !== ctxGrp.expected.join() || !ctxGrp.countsOk) problems.push(`Context chart did not group by raw numeric value (got [${ctxGrp.actual}], expected [${ctxGrp.expected}])`);
  if (ctxSelected) {
    if (await page.locator("#ch-ctx svg").evaluate(svgScale) > 1.5) problems.push("monthly-plan Context chart is inflated over 1.5×");
    const group = page.locator("#c-ctx [data-grp]").first();
    if (await group.getAttribute("tabindex") !== "0") problems.push("Context groups are not in the keyboard tab order");
    const expanded = await page.evaluate(() => {
      const g = document.querySelector("#c-ctx [data-grp]");
      g.focus({ preventScroll: true });
      const showedTip = document.querySelector("#tip").classList.contains("on");
      g.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      const next = document.querySelector(`#c-ctx [data-grp="${g.dataset.grp}"]`);
      return showedTip && next?.getAttribute("aria-expanded") === "true" && document.activeElement === next
        && !document.querySelector("#tip").classList.contains("on");
    });
    if (!expanded) problems.push("Enter on a Context group did not expand it, retain focus and dismiss its tooltip");
  }
  await page.click(".cmpreset");
  const hash = await page.evaluate(() => new Promise(resolve => {
    addEventListener("hashchange", () => resolve({
      chart: new URLSearchParams(location.search).get("chart"), visible: !!document.querySelector("#ch-price").getClientRects().length
    }), { once: true });
    location.hash = "ch-price";
  }));
  if (hash.chart === "price" && !hash.visible) problems.push("hash navigation left chart=price in the URL with its chart hidden");
  await page.goto(url + "?tab=charts&chart=price&lens=sub", { waitUntil: "load" });
  if (new URL(page.url()).searchParams.get("chart") === "price" || await page.locator("#ch-price").isVisible() || !await page.locator("#ch-effcost").isVisible()) problems.push("an explicit monthly-plan link did not fall back to cost by effort");
  await page.click("#t-bench");
  if (await page.locator("#rankview").count()) await page.click("#rankview");
  const singleBar = benchmarkBar(page);
  await singleBar.evaluate(svg => { svg.closest(".card").style.gridColumn = "1 / -1"; });
  if (await singleBar.evaluate(svgScale) > 1.5) problems.push("single-card Benchmarks chart is inflated over 1.5×");
  if (await page.locator("#heatview").count()) await page.click("#heatview");

  enqueue(async () => {
    const bad = m => problems.push("unified compare: " + m);
    const ctx = await openContext({ viewport: { width: 1440, height: 900 } });
    try {
      const p = await ctx.newPage();
      p.on("pageerror", e => bad(`pageerror: ${e.message}`));
      await p.goto(url+"?tab=board", { waitUntil: "load" });
      const pair = await p.evaluate(() => {
        const vis = [...document.querySelectorAll("#board tbody tr[data-m]")].map(r => byName[r.dataset.m]).filter(Boolean);
        return vis.filter(m => val(m, "aaii") != null && effRowsAll(m).some(r => r.cost > 0) && effRowsAll(m).some(r => r.ttft > 0)).slice(0, 2).map(m => m.name);
      });
      if (pair.length !== 2) bad("could not find two Overview models with Index, effort cost and effort latency");
      else {
        const sameSet = (a, b) => a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");
        for (const n of pair) await p.locator(`#board tr[data-m="${n}"] .comparecheck`).check();
        await p.click("#jumpcompare");
        await p.click("#opencharts");
        if (!await p.isVisible("#p-quad.on:focus")) bad("View charts did not focus the chart workspace");
        const hasSel = (await p.locator("#chartlinks").count()) > 0;
        if (hasSel) await selectChart(p, "index");
        const idxModels = await p.locator("#c-index svg .barlab title").evaluateAll(ts => ts.map(t => t.textContent));
        if (!sameSet(idxModels, pair)) bad(`Compare Index plotted ${idxModels.length} models instead of explicit pair ${JSON.stringify(pair)}`);
        for (const [id, host] of [["effcost", "#c-effcost"], ["efflat", "#c-efflat"]]) {
          if (hasSel) await selectChart(p, id);
          const series = await p.locator(`${host} .effg`).evaluateAll(gs => gs.map(g => g.dataset.m));
          if (!sameSet(series, pair)) bad(`${id} plotted ${series.length} models instead of explicit pair ${JSON.stringify(pair)}`);
        }
        await p.click("#pricing-tool");
        if (hasSel) await selectChart(p, "price");
        else await p.evaluate(() => { secGo("price"); syncURL(); });
        await p.selectOption("#xaxis", "costTask");
        await p.selectOption("#yaxis", "webdev");
        await p.reload({ waitUntil: "load" });
        const afterX = await p.inputValue("#xaxis"), afterY = await p.inputValue("#yaxis");
        if (afterX !== "costTask" || afterY !== "webdev") bad(`refresh lost custom price axes (got x=${afterX}, y=${afterY})`);
        if (hasSel && ((await p.locator("[data-chart=price]").getAttribute("aria-current")) !== "page" || !(await p.locator("#ch-price").isVisible()))) bad("refresh did not keep the price chart active");
        const plot = await p.evaluate(() => {
          const measured = [...compared].filter(n => val(byName[n], "costTask") > 0 && val(byName[n], "webdev") != null);
          const absent = [...compared].filter(n => !measured.includes(n));
          const ticks = [...document.querySelectorAll('#quad text.axlab[text-anchor="end"]')].map(t => t.textContent);
          return { missing: absent.filter(n => !document.querySelector("#chartmissing").title.includes(n)),
            duplicateTicks: ticks.length !== new Set(ticks).size, expected: measured.length, plotted: document.querySelectorAll("#quad circle.pt").length };
        });
        if (plot.missing.length || plot.duplicateTicks || plot.expected !== plot.plotted) bad(`narrow chart is misleading: ${JSON.stringify(plot)}`);
        if (hasSel) await selectChart(p, "index");
        else await p.evaluate(() => secGo("index"));
        const afterIdx = await p.locator("#c-index svg .barlab title").evaluateAll(ts => ts.map(t => t.textContent));
        if (!sameSet(afterIdx, pair)) bad(`refresh lost compared models on Compare Index (${afterIdx.length} models)`);
        await p.click("#t-board");
        const checked = await p.locator("#board tbody tr[data-m] .comparecheck:checked").evaluateAll(cs => cs.map(c => c.closest("tr").dataset.m));
        if (!sameSet(checked, pair)) bad(`refresh lost checked Overview models (${JSON.stringify(checked)})`);
      }
      const mixed = await p.evaluate(() => {
        const available = new Set(effCands().map(m => m.name));
        const other = MODELS.find(m => !available.has(m.name));
        return other && [slug(effCands()[0].name), slug(other.name)];
      });
      if (mixed) {
        await p.goto(url + `?tab=charts&chart=effcost&models=${mixed.join(",")}`);
        await p.fill("#effq",await p.evaluate(()=>[...state.effSel][0]));
        await p.locator("#efflist button[aria-pressed=true]").first().click();
        if (new URL(p.url()).searchParams.get("models") !== mixed[1]) bad("removing the last effort series dropped a model without effort data");
        await p.reload(); await p.click("#t-bench");
        if (await p.locator("#heatmap tbody tr").count() !== 1) bad("non-effort pick did not survive reload");
      }
      await p.goto(url + "?tab=sources#caveats-h");
      if (!(await p.isVisible("#p-src.on #src-h:target"))) bad("legacy Sources anchor needs a new destination");
    } finally { await ctx.close(); }
  });

  enqueue(async () => {
    const bad = m => problems.push("board filter scoping: " + m);
    const ctx = await openContext({ viewport: { width: 1440, height: 900 } });
    try {
      const p = await ctx.newPage();
      p.on("pageerror", e => bad(`pageerror: ${e.message}`));
      await p.goto(url+"?tab=board", { waitUntil: "load" });
      const count = () => p.locator("#c-tasktokens svg circle.pt").count();
      await selectChart(p,"tasktokens");
      const curated = await count();
      await p.click("#show-all-models");
      const full = await p.evaluate(() => aaTaskRows("tasktokens", "all", AA_TASK_SNAPSHOT.rows).length);
      if (await count() !== full || full <= curated) bad("Show all did not restore the full AA task snapshot");
      await p.click(".cmpreset");
      if (await count() !== curated) bad("Reset did not restore curated task settings");
      await p.click("#t-board");
      if (!(await p.locator("#provsel").isVisible())) await p.click("#railtog");
      await p.selectOption("#provsel", "OpenAI");
      await selectChart(p,"tasktokens");
      const narrowed = await count();
      if (!narrowed || narrowed >= full) bad("Board provider filter did not narrow AA settings");
      const exactRows = p.locator("#aatask-table tbody tr");
      const exactCount = await exactRows.count();
      await p.selectOption("#tasktokens-effort", "high");
      if (await exactRows.count() >= exactCount) bad("exact values did not follow published effort");
      await p.selectOption("#tasktokens-effort", "all");
      for (const id of ["effcost", "efflat"]) {
        await selectChart(p,id);
        const series = await p.locator(`#c-${id} .effg`).evaluateAll(gs => gs.map(g => g.dataset.m));
        if (!await p.evaluate(ms => ms.length && ms.every(n => byName[n]?.prov === "OpenAI"), series)) bad("provider scope did not follow the effort charts");
      }
      await p.click("#t-board");
      await p.selectOption("#provsel", "");
      await p.fill("#q", "no model matches this search");
      await selectChart(p,"tasktokens");
      if (await exactRows.count() || !(await p.isVisible("#c-tasktokens .empty"))) bad("unmatched search left task settings behind");
      await p.click("#t-board");
      await p.fill("#q", "Qwen4 35B A3B");
      await selectChart(p,"tasktokens");
      if (!(await exactRows.count()) || !(await exactRows.evaluateAll(rows => rows.every(row => row.textContent.includes("Qwen4 35B A3B"))))) bad("Qwen search returned unrelated task variants");
      await p.click("#t-board");
      await p.fill("#q", "");
      await selectChart(p,"tasktokens");
      if (await count() !== curated) bad("clearing Board filters did not restore curated settings");
    } finally { await ctx.close(); }
  });

  {
    const bad = m => problems.push("effort lines: " + m);
    const C = "#c-effcost", vp = page.viewportSize();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await selectChart(page, "effcost");
    await page.waitForFunction(() => !!document.querySelector("#c-effcost svg"));
    let effReady = true;
    for (const id of ["efflat", "effcost"]) {
      if (!(await selectChart(page, id))) { effReady = false; break; }
      if (!(await page.locator(".chartaside #cmp").isVisible())) bad(`the ${id} chart has no sidebar controls`);
      const right = await page.evaluate(() => document.querySelector(".chartaside").getBoundingClientRect().left >= document.querySelector(".chartstage").getBoundingClientRect().right);
      if (!right) bad("the desktop models sidebar is not to the right of the chart");
    }
    if (effReady) {
    await page.evaluate(() => { window.__cmp = state.cmp; state.cmp = { linear: false, pareto: false, labels: true, hideEff: new Set() }; effChange(effPreset("default")); });
    const toChart = () => page.evaluate(c => scrollBy(0, document.querySelector(c).getBoundingClientRect().top - 230), C);
    const at = async (i, f = null) => page.evaluate(([c, i, f]) => {
      const ch = effUI.charts[c], b = ch.svg.getBoundingClientRect(), k = b.width / ch.g.W, p = ch.P[i], q = f ? ch.P[f[0]] : p, t = f ? f[1] : 0;
      return [b.left + (p.px + (q.px - p.px) * t) * k, b.top + (p.py + (q.py - p.py) * t) * k]; }, [C, i, f]);
    const card = page.locator(`${C} .effcard`), away = () => page.mouse.move(5, 5);
    const ui = () => page.evaluate(c => ({ hov: effUI.hov && effUI.hov.host === c ? effUI.hov.i : -1, pin: effUI.pin, latch: effUI.latch,
      hl: document.querySelector(c + " .effsvg").classList.contains("hl"), on: [...document.querySelectorAll(c + " .effg.on")].map(g => g.dataset.m) }), C);
    await toChart();
    const iso = await page.evaluate(c => { const P = effUI.charts[c].P, p = P.find(p => P.every(q => q === p || Math.hypot(q.px - p.px, q.py - p.py) > 30)), r = p.r;
      return { i: p.i, name: p.m.name, level: EFF_NAME[r.e], dd: [String(r.aaii), r.cost != null ? "$"+r.cost : "—", r.speed != null ? r.speed + " tok/s" : "—", r.ttft != null ? r.ttft + " s" : "—"], url: BENCH.aaii.url, n: P.length }; }, C);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const href0 = page.url();

    await page.mouse.move(...await at(iso.i));
    if (!(await card.isVisible())) bad("hovering a point shows no card");
    const hoverText = await card.innerText();
    if (!hoverText.includes(iso.name) || hoverText.includes("Pinned")) bad(`hover card text is wrong: ${JSON.stringify(hoverText)}`);
    if (await card.getByRole("button", { name: "Close details" }).count()) bad("hover card offers a close button before it is pinned");
    if ((await page.locator(`${C} .effcross line`).count()) !== 2) bad("hover does not draw two crosshair lines");
    if ((await page.locator(`${C} .effxv text`).count()) !== 2) bad("hover does not print the values at the axes");
    if ((await page.locator(`${C} .effpt.act`).count()) !== 1) bad("hover does not enlarge exactly one point");
    let u = await ui();
    if (!u.hl || u.on.join() !== iso.name) bad("hover does not dim the other series");
    await away();
    if (await card.isVisible()) bad("an unpinned card stays after the pointer leaves");

    await page.mouse.click(...await at(iso.i));
    await away();
    if (!(await card.isVisible())) bad("a pinned card does not survive the pointer leaving");
    const head = await card.locator(".effcs").innerText();
    if (!head.includes(iso.level) || !head.includes("Pinned")) bad(`pinned card heading is wrong: ${JSON.stringify(head)}`);
    if ((await card.locator("b").innerText()).trim() !== iso.name) bad("pinned card names the wrong model");
    const dt = await card.locator("dt").allInnerTexts(), dd = await card.locator("dd").allInnerTexts();
    if (dt.join("|") !== "Index score|Cost per index task|Output speed|Time to first answer token") bad(`card fields are ${dt.join("|")}`);
    if (dd.join("|") !== iso.dd.join("|")) bad(`card values ${dd.join("|")} ≠ ${iso.dd.join("|")}`);
    if ((await card.locator("a").getAttribute("href")) !== iso.url) bad("card source link is not BENCH.aaii.url");
    if (page.url() !== href0) bad("pinning changed the URL");
    if ((await page.locator(`${C} .effhit[aria-pressed="true"]`).count()) !== 1) bad("the pinned point is not marked pressed");
    await card.getByRole("button", { name: "Close details" }).click();
    if (await card.isVisible()) bad("the close button does not close the card");
    await page.mouse.click(...await at(iso.i)); await away();
    await page.keyboard.press("Escape");
    if (await card.isVisible()) bad("Escape does not close the card");

    const hit = page.locator(`${C} .effhit`).nth(iso.i);
    if (!(await hit.getAttribute("aria-label") || "").startsWith(iso.name + ", ")) bad("a point's accessible name does not start with its model");
    await hit.focus(); await page.keyboard.press("Enter");
    if (!(await ui()).pin || !(await card.isVisible())) bad("Enter on a focused point does not pin it");
    await page.keyboard.press(" ");
    if ((await ui()).pin) bad("Space on the pinned point does not release it");
    await page.evaluate(() => document.activeElement.blur());

    await page.mouse.click(...await at(iso.i)); await away();
    await page.evaluate(n => effChange([...state.effSel].filter(x => x !== n)), iso.name);
    if ((await ui()).pin || await card.isVisible()) bad("a card outlives its model being removed");
    await page.evaluate(() => effChange(effPreset("default")));

    await toChart();
    const lab = page.locator(`${C} .efflab`).first(), labName = await lab.getAttribute("data-m");
    await lab.click(); await away();
    u = await ui();
    if (!u.hl || u.on.join() !== labName || (await lab.getAttribute("aria-pressed")) !== "true") bad("a label click does not latch its series");
    if (await card.isVisible()) bad("a label shows a card");
    await page.evaluate(n => { effHover([...state.effSel].find(x => x !== n)); effHover(null); }, labName);
    u = await ui();
    if (!u.hl || u.on.join() !== labName) bad("the latched highlight is lost when a picker chip is hovered and left");
    await lab.click(); await away();
    u = await ui();
    if (u.hl || u.latch || (await lab.getAttribute("aria-pressed")) !== "false") bad("a second label click does not release the latch");

    const title = () => page.locator(`${C} .axtitle`).first().textContent();
    if (!/log scale$/.test(await title())) bad("the default axis title does not say log scale");
    if (await page.locator(`${C} .efffront`).count()) bad("a frontier is drawn while Pareto is off");
    const lvl = await page.evaluate(c => { const P = effUI.charts[c].P, e = P.find(p => p.r.e !== "one").r.e; state.cmp = { linear: true, pareto: true, labels: false, hideEff: new Set([e]) };
      renderEffLines(); return { e, n: P.filter(p => p.r.e === e).length }; }, C);
    if (!/linear scale$/.test(await title())) bad("the axis title does not say linear scale");
    if ((await page.locator(`${C} .axlab`).first().textContent()) !== "$0") bad("the linear axis does not start at $0");
    if ((await page.locator(`${C} .efffront`).count()) !== 1 || !(await page.locator(`${C} .effring`).count())) bad("Pareto draws no frontier");
    if (!(await page.locator(`${C} .effpt.dom`).count())) bad("Pareto dims no dominated point");
    const ringed = await page.evaluate(c => { const P = effUI.charts[c].P, f = P.filter(p => !P.some(q => q !== p && q.r.cost <= p.r.cost && q.r.aaii >= p.r.aaii && (q.r.cost < p.r.cost || q.r.aaii > p.r.aaii)));
      return [new Set(f.map(p => p.px.toFixed(1) + "," + p.py.toFixed(1))).size, document.querySelectorAll(c + " .effring").length]; }, C);
    if (ringed[0] !== ringed[1]) bad(`${ringed[1]} frontier points ringed, ${ringed[0]} are non-dominated`);
    if (await page.locator(`${C} .efflab, ${C} .effleader`).count()) bad("labels off still draws labels or leader lines");
    if (!(await page.locator(`${C} .effline`).count())) bad("labels off removed the lines");
    const n1 = await page.locator(`${C} .effhit`).count();
    if (n1 !== iso.n - lvl.n) bad(`hiding ${lvl.e} left ${n1} points, expected ${iso.n - lvl.n}`);
    await page.evaluate(() => { state.cmp = { linear: false, pareto: false, labels: true, hideEff: new Set(), dial: "all", cap: "any", spot: [], cal: null }; renderEffLines(); });

    // Frontier Workbench: zero horizontal leader lines, Spotlight + Ghost Field, Effort Dial, Budget Curtain, A<->B Caliper.
    const wb = await page.evaluate(c => ({
      leaders: document.querySelectorAll(c + " .effleader").length,
      spots: document.querySelectorAll(c + " .effg.spot").length,
      ghosts: document.querySelectorAll(c + " .effg.ghost").length,
      pills: document.querySelectorAll(c + " .effpill").length,
      cal: document.querySelectorAll(c + " .effcal").length,
      verdict: (document.querySelector("#effverdict")?.textContent || "").trim(),
      receipt: (document.querySelector("#effreceipt")?.textContent || "").trim()
    }), C);
    if (wb.leaders !== 0) bad(`horizontal leader lines still drawn (${wb.leaders})`);
    if (wb.spots !== 3 || wb.ghosts < 5 || wb.pills !== 3) bad(`unexpected Spotlight/Ghost split: ${JSON.stringify(wb)}`);
    if (wb.cal !== 1 || !wb.verdict || !wb.receipt.includes("Index Δ")) bad(`missing verdict headline or A<->B caliper receipt: ${JSON.stringify(wb)}`);

    for (const [vw, vh] of [[1280, 800], [1024, 720], [820, 720]]) enqueue(async () => {
      const vpPage = await openSharedPage({ width: vw, height: vh });
      try {
      vpPage.on("pageerror", e => bad(`viewport ${vw}x${vh} pageerror: ${e.message}`));
      await vpPage.goto(url, { waitUntil: "load" });
      await vpPage.evaluate(() => document.fonts.ready);
      const geom = await vpPage.evaluate(() => {
        const wrap = document.querySelector("#c-effcost .effwrap").getBoundingClientRect();
        const svg = document.querySelector("#c-effcost svg").getBoundingClientRect();
        const rec = document.querySelector("#effreceipt").getBoundingClientRect();
        return { wrapBottom: wrap.bottom, svgBottom: svg.bottom, recTop: rec.top };
      });
      if (geom.svgBottom > geom.recTop + 0.5 || geom.wrapBottom > geom.recTop + 0.5) bad(`${vw}x${vh}: plot/legend overlapped #effreceipt (${JSON.stringify(geom)})`);
      await vpPage.locator('#effreceipt [data-cal="swap"]').scrollIntoViewIfNeeded();
      const hitSwap = await vpPage.evaluate(() => {
        const swap = document.querySelector('#effreceipt [data-cal="swap"]').getBoundingClientRect();
        return !!document.elementFromPoint(swap.left + swap.width / 2, swap.top + swap.height / 2)?.closest('[data-cal="swap"]');
      });
      if (!hitSwap) bad(`${vw}x${vh}: Swap button intercepted after scrolling into view`);
      await vpPage.click('#effreceipt [data-cal="swap"]');
      if (!new URL(vpPage.url()).searchParams.get("cal")) bad(`${vw}x${vh}: Swap click did not update cal URL param`);
      await vpPage.click('#effreceipt [data-cal="clear"]');
      if (await vpPage.locator("#c-effcost .effcal").count() !== 0 || new URL(vpPage.url()).searchParams.get("cal") !== "0") bad(`${vw}x${vh}: Clear click did not dismiss caliper and record cal=0`);

      // S2 & S12 & S13: At 1024x720, check 4-pill collision avoidance AND Time vs intelligence -> Low A/B tag separation + fractional Wait Δ.
      if (vw === 1024) {
        await vpPage.click('[data-cmp="reset-view"]');
        await vpPage.click('#effdial [data-dial="high"]');
        for (const name of ["Gemini 4 Carbon", "Gemini 4 Neon"]) {
          const btn = vpPage.locator(`#efflist button.spot-btn[data-spot="${name}"]`);
          if ((await btn.getAttribute("aria-checked")) === "false") await btn.click();
        }
        const pillCheck = await vpPage.evaluate(() => {
          const pills = [...document.querySelectorAll("#c-effcost .effpill")].map(g => {
            const r = g.querySelector(".effpill-bg").getBoundingClientRect();
            const t = g.querySelector(".effpill-txt").getBoundingClientRect();
            return { m: g.dataset.m, x: r.left, y: r.top, r: r.right, b: r.bottom, textFits: t.right <= r.right + 1 };
          });
          const tags = [...document.querySelectorAll("#c-effcost .caliper-tag-bg")].map(el => {
            const r = el.getBoundingClientRect();
            return { x: r.left, y: r.top, r: r.right, b: r.bottom };
          });
          const overlaps = [];
          for (let i = 0; i < pills.length; i++) {
            for (let j = i + 1; j < pills.length; j++) {
              const a = pills[i], b = pills[j];
              const ox = Math.max(0, Math.min(a.r, b.r) - Math.max(a.x, b.x));
              const oy = Math.max(0, Math.min(a.b, b.b) - Math.max(a.y, b.y));
              if (ox > 0 && oy > 0) overlaps.push({ a: a.m, b: b.m, ox: Math.round(ox), oy: Math.round(oy) });
            }
            for (const tag of tags) {
              const a = pills[i];
              const ox = Math.max(0, Math.min(a.r, tag.r) - Math.max(a.x, tag.x));
              const oy = Math.max(0, Math.min(a.b, tag.b) - Math.max(a.y, tag.y));
              if (ox > 0 && oy > 0) overlaps.push({ a: a.m, b: "caliper-tag", ox: Math.round(ox), oy: Math.round(oy) });
            }
          }
          return { count: pills.length, names: pills.map(p => p.m), overlaps, clipped: pills.filter(p => !p.textFits).map(p => p.m) };
        });
        if (pillCheck.count !== 4 || !pillCheck.names.includes("Gemini 4 Carbon") || !pillCheck.names.includes("Gemini 4 Neon") || pillCheck.overlaps.length || pillCheck.clipped.length) {
          bad(`1024x720 High + Carbon/Neon pills overlapped or clipped: ${JSON.stringify(pillCheck)}`);
        }

        // S12 & S13: Time vs intelligence -> Low has non-overlapping A/B tags, no pill-tag collision, and fractional Wait Δ (+0.32s).
        await vpPage.click('[data-cmp="reset-view"]');
        await selectChart(vpPage, "efflat");
        await vpPage.click('#effdial [data-dial="low"]');
        const latLow = await vpPage.evaluate(() => {
          const tags = [...document.querySelectorAll("#c-efflat .caliper-tag-bg")].map(el => el.getBoundingClientRect());
          const pills = [...document.querySelectorAll("#c-efflat .effpill-bg")].map(el => el.getBoundingClientRect());
          const ov = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) > 0 && Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) > 0;
          const tagOverlap = tags.length === 2 && ov(tags[0], tags[1]);
          const pillTagOverlap = pills.some(p => tags.some(t => ov(p, t)));
          const receipt = (document.querySelector("#effreceipt")?.textContent || "").trim();
          return { tags: tags.length, tagOverlap, pillTagOverlap, receipt };
        });
        if (latLow.tags !== 2 || latLow.tagOverlap || latLow.pillTagOverlap || !latLow.receipt.includes("+0.32s")) {
          bad(`1024x720 Time vs intelligence Low caliper tags or fractional Wait Δ failed: ${JSON.stringify(latLow)}`);
        }
      }
      } finally { await vpPage.close(); }
    });

    await page.click('#effdial [data-dial="high"]');
    const highSlice = await page.evaluate(c => ({
      url: location.search,
      comets: document.querySelectorAll(c + " .effcomet").length,
      dots: document.querySelectorAll(c + " .effpt").length,
      series: document.querySelectorAll(c + " .effg").length
    }), C);
    if (!highSlice.url.includes("effort=high") || highSlice.dots !== highSlice.series || !highSlice.comets) bad(`Effort Dial High slice failed: ${JSON.stringify(highSlice)}`);

    // S5: Medium effort ranks Gemini 4 Carbon (58.4) ahead of GPT-6.3 Astra (57.2).
    await page.click('#effdial [data-dial="medium"]');
    const medCheck = await page.evaluate(c => ({
      spots: [...document.querySelectorAll(c + " .effg.spot")].map(g => g.dataset.m),
      verdict: (document.querySelector("#effverdict")?.textContent || "").trim()
    }), C);
    if (!medCheck.spots.includes("Gemini 4 Carbon") || !medCheck.verdict.includes("Gemini 4 Carbon") || !medCheck.verdict.includes("58.4")) {
      bad(`Medium effort did not rank Gemini 4 Carbon (58.4) as leader: ${JSON.stringify(medCheck)}`);
    }

    // S6 & S7: Max effort chart spotlight matches Models deck 1:1 and omission/context counts match drawn count.
    await page.click('#effdial [data-dial="max"]');
    const maxCheck = await page.evaluate(c => {
      const drawn = document.querySelectorAll(c + " .effg").length;
      const chartSpots = [...document.querySelectorAll(c + " .effg.spot")].map(g => g.dataset.m).sort();
      const deckSpots = [...document.querySelectorAll('#efflist .spot-btn[aria-checked="true"]')].map(b => b.dataset.spot).sort();
      const missing = (document.querySelector("#chartmissing")?.textContent || "").trim();
      const ctx = (document.querySelector("#effctx-cost")?.textContent || "").trim();
      return { drawn, total: chartModels().length, chartSpots, deckSpots, missing, ctx };
    }, C);
    if (JSON.stringify(maxCheck.chartSpots) !== JSON.stringify(maxCheck.deckSpots)) bad(`Max effort chart/deck spotlight mismatch: ${JSON.stringify(maxCheck)}`);
    if (maxCheck.missing !== `${maxCheck.total - maxCheck.drawn} unplotted` || !maxCheck.ctx.includes(`${maxCheck.drawn} of ${maxCheck.total} picked models drawn`)) {
      bad(`Max effort omission or context count mismatch: ${JSON.stringify(maxCheck)}`);
    }
    // S7 full-roster check: Show all + Max uses full selection denominator (114) matching drawn + unplotted.
    await page.click("#show-all-models");
    const allMaxCheck = await page.evaluate(c => ({
      drawn: document.querySelectorAll(c + " .effg").length,
      total: chartModels().length,
      missing: (document.querySelector("#chartmissing")?.textContent || "").trim(),
      ctx: (document.querySelector("#effctx-cost")?.textContent || "").trim()
    }), C);
    if (allMaxCheck.total !== nModels || allMaxCheck.missing !== `${allMaxCheck.total - allMaxCheck.drawn} unplotted` || !allMaxCheck.ctx.includes(`${allMaxCheck.drawn} of ${allMaxCheck.total} picked models drawn`)) {
      bad(`Show all + Max context denominator mismatch: ${JSON.stringify(allMaxCheck)}`);
    }
    await page.click(".cmpreset");
    await page.click('#effdial [data-dial="all"]');

    await page.click('#effbudget [data-cap="20"]');
    const cap20 = await page.evaluate(c => ({
      url: location.search,
      out: document.querySelectorAll(c + " .effg.budget-out").length,
      front: document.querySelectorAll(c + " .efffront").length,
      verdict: (document.querySelector("#effverdict")?.textContent || "").trim()
    }), C);
    if (!cap20.url.includes("cap=20") || !cap20.out || cap20.front !== 1 || !cap20.verdict.includes("Under $20/mo")) bad(`Budget Curtain <=$20 failed: ${JSON.stringify(cap20)}`);

    // S11: Under <=$20 curtain, Grok 4.7 Extra High's receipt plan gate shows $10 GitHub Copilot Pro (within cap), NOT $30 X Premium.
    const grokCap20 = await page.evaluate(() => {
      effChange([...chartModels().map(m => m.name), "Grok 4.7"], true);
      state.cmp.cap = "20";
      state.cmp.cal = [{ m: "Grok 4.7", e: "xhigh" }, { m: "GPT-6.3 Astra", e: "max" }];
      renderEffLines();
      const txt = (document.querySelector("#effreceipt")?.textContent || "").trim();
      cmpResetModels();
      state.cmp.cap = "20";
      renderEffLines();
      return txt;
    });
    if (!grokCap20.includes("$10 GitHub Copilot Pro") || grokCap20.includes("$30")) {
      bad(`<=$20 curtain receipt showed over-cap plan for Grok 4.7 Extra High: ${JSON.stringify(grokCap20)}`);
    }

    // S3: <=$5 curtain respects per-effort plan eligibility (Gemini 4 Hydrogen reaches High 51 on Google AI Plus, NOT Extra high 54.1).
    await page.click('#effbudget [data-cap="5"]');
    const cap5 = await page.evaluate(c => ({
      verdict: (document.querySelector("#effverdict")?.textContent || "").trim(),
      receipt: (document.querySelector("#effreceipt")?.textContent || "").trim(),
      front: (document.querySelector(c + " .efffrontlist")?.textContent || "").trim(),
      outPts: document.querySelectorAll(c + ' .effg[data-m="Gemini 4 Hydrogen"] .effpt.budget-out').length
    }), C);
    if (cap5.verdict.includes("54.1") || cap5.front.includes("54.1") || !cap5.verdict.includes("51") || cap5.outPts < 1) {
      bad(`<=$5 curtain recommended ineligible effort (>High) for Gemini 4 Hydrogen: ${JSON.stringify(cap5)}`);
    }

    // S4: Open curtain on proprietary default roster shows honest empty state (never closed models) and blocks manual pin bypass.
    await page.click('#effbudget [data-cap="open"]');
    const capOpen = await page.evaluate(c => ({
      spots: document.querySelectorAll(c + " .effg.spot").length,
      cal: document.querySelectorAll(c + " .effcal").length,
      front: document.querySelectorAll(c + " .efffront").length,
      verdict: (document.querySelector("#effverdict")?.textContent || "").trim(),
      astraDisabled: !!document.querySelector('#efflist button.spot-btn[data-spot="GPT-6.3 Astra"]')?.disabled
    }), C);
    if (capOpen.spots !== 0 || capOpen.cal !== 0 || capOpen.front !== 0 || !capOpen.verdict.includes("No selected models qualify") || !capOpen.astraDisabled) {
      bad(`Open curtain on default roster did not stay empty or allowed closed pin: ${JSON.stringify(capOpen)}`);
    }
    await page.click('#effbudget [data-cap="any"]');

    // S8: Comparing GPT-6.3 Astra and Claude Opus 5.5 must keep distinct $20 plans separate.
    const planGate = await page.evaluate(() => {
      state.cmp.cal = [{ m: "GPT-6.3 Astra", e: "max" }, { m: "Claude Opus 5.5", e: "max" }];
      renderEffLines();
      return (document.querySelector("#effreceipt")?.textContent || "").trim();
    });
    if (!planGate.includes("ChatGPT Plus") || !planGate.includes("Claude Pro")) {
      bad(`Plan gate collapsed distinct $20 plans: ${JSON.stringify(planGate)}`);
    }

    // S10: Swap and Clear serialize caliper state into URL and survive reload.
    await page.click('#effreceipt [data-cal="swap"]');
    const swappedUrl = page.url();
    const swappedPair = await page.locator("#effreceipt .wb-pair").textContent();
    if (!swappedUrl.includes("cal=claude-opus-5.5@max,gpt-6.3-astra@max")) bad(`Swap did not serialize cal URL: ${swappedUrl}`);
    enqueue(async () => {
      const calPage = await openSharedPage({ width: 1440, height: 1000 });
      try {
        await calPage.goto(swappedUrl, { waitUntil: "load" });
        if ((await calPage.locator("#effreceipt .wb-pair").textContent()) !== swappedPair) bad("swapped caliper did not survive reload");
        await calPage.click('#effreceipt [data-cal="clear"]');
        if (!calPage.url().includes("cal=0")) bad(`Clear did not write cal=0: ${calPage.url()}`);
        await calPage.reload({ waitUntil: "load" });
        if (await calPage.locator("#c-effcost .effcal").count() !== 0) bad("cleared caliper (cal=0) did not survive reload");
        await calPage.goto(url, { waitUntil: "load" });
        await calPage.click('#effreceipt [data-cal="swap"]');
        if (!(await calPage.locator('#cmpeff [data-e="max"]').isVisible())) await calPage.click("#cmpeff-menu summary");
        await calPage.click('#cmpeff [data-e="max"]');
        await calPage.evaluate(() => setCalAnchor(0, "Claude Fable 5.2", "low"));
        const reval = await calPage.evaluate(() => ({
          calParam: new URL(location.href).searchParams.get("cal") || "",
          pair: (document.querySelector("#effreceipt .wb-pair")?.textContent || "").trim()
        }));
        if (reval.calParam.includes("@max") || !reval.calParam.startsWith("claude-fable-5.2@low,") || !reval.pair.includes("Claude Fable 5.2 Low")) {
          bad(`Measure from A after hiding Max retained hidden anchor: ${JSON.stringify(reval)}`);
        }
        await calPage.goto(url, { waitUntil: "load" });
        await calPage.click('#effreceipt [data-cal="clear"]');
        const shiftPts = await calPage.evaluate(() => {
          const ch = effUI.charts["#c-effcost"], b = ch.svg.getBoundingClientRect(), k = b.width / ch.g.W;
          const xy = (m, e) => { const p = ch.P.find(x => x.m.name === m && x.r.e === e); return [b.left + p.px * k, b.top + p.py * k]; };
          return [xy("Claude Fable 5.2", "low"), xy("Claude Fable 5.2", "high")];
        });
        await calPage.keyboard.down("Shift");
        await calPage.mouse.click(...shiftPts[0]);
        await calPage.mouse.click(...shiftPts[1]);
        await calPage.keyboard.up("Shift");
        const s14 = await calPage.evaluate(() => ({
          calCount: document.querySelectorAll("#c-effcost .effcal").length,
          calParam: new URL(location.href).searchParams.get("cal") || "",
          pair: (document.querySelector("#effreceipt .wb-pair")?.textContent || "").trim()
        }));
        if (s14.calCount !== 1 || s14.calParam !== "claude-fable-5.2@low,claude-fable-5.2@high" || !s14.pair.includes("Claude Fable 5.2 Low")) {
          bad(`Shift+click two points after Clear did not create caliper: ${JSON.stringify(s14)}`);
        }
        await calPage.evaluate(() => setCalAnchor(1, "GPT-6.3 Astra", "persistent"));
        if (!calPage.url().includes("gpt-6.3-astra@persistent")) bad(`Cost chart did not serialize Astra Persistent anchor: ${calPage.url()}`);
        await selectChart(calPage, "efflat");
        if (calPage.url().includes("@persistent")) bad(`Switching to Time vs intelligence retained unplottable @persistent in URL: ${calPage.url()}`);
        await selectChart(calPage, "effcost");
        await calPage.evaluate(() => { state.cmp.cal = [{ m: "GPT-6.3 Astra", e: "medium" }, { m: "GPT-6.2 Sol", e: "max" }]; renderEffLines(); });
        const same1 = (await calPage.locator("#effreceipt").textContent()).trim();
        await calPage.click('#effreceipt [data-cal="swap"]');
        const same2 = (await calPage.locator("#effreceipt").textContent()).trim();
        if (!same1.includes("Same cost") || !same2.includes("Same cost")) bad(`Equal-cost comparison reported misleading ratio: ${JSON.stringify([same1, same2])}`);
        await calPage.setViewportSize({ width: 390, height: 844 });
        await calPage.goto(url + "?cal=gemini-4-neon@xhigh,claude-fable-5.2@low", { waitUntil: "load" });
        const badgeCol = await calPage.evaluate(() => {
          const tags = [...document.querySelectorAll("#c-effcost .caliper-tag-bg")].map(el => el.getBoundingClientRect());
          const badges = [...document.querySelectorAll("#c-effcost .effbadge")].map(el => el.getBoundingClientRect());
          const ov = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) > 0 && Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) > 0;
          return { tags: tags.length, badges: badges.length, hits: badges.filter(b => tags.some(t => ov(b, t))).length };
        });
        if (badgeCol.tags !== 2 || !badgeCol.badges || badgeCol.hits > 0) bad(`390x844 caliper tags overlapped numbered badges: ${JSON.stringify(badgeCol)}`);
      } finally { await calPage.close(); }
    });

    await page.click('[data-cmp="reset-view"]');
    if (await page.locator(`${C} .effcal`).count() !== 1) bad("Reset view did not restore the default A<->B caliper");

    // S9: Activating a Spotlight switch with Space preserves keyboard focus on that switch.
    const fourth = await page.evaluate(() => [...document.querySelectorAll('#efflist button.spot-btn[aria-checked="false"]:not(:disabled)')].find(b => b.closest(".deck-item")?.querySelector("button.deck-row[aria-pressed='true']"))?.dataset.spot);
    if (fourth) {
      const sw = page.locator(`#efflist button.spot-btn[data-spot="${fourth}"]`);
      await sw.focus();
      await page.keyboard.press("Space");
      const focusedAfter = await page.evaluate(n => document.activeElement?.matches(`#efflist button.spot-btn[data-spot="${n}"]`), fourth);
      if (!focusedAfter) bad(`Space on Spotlight switch for ${fourth} dropped keyboard focus`);
      if (await page.locator(`${C} .effg.spot`).count() !== 4 || !page.url().includes("spot=")) bad("pinning a 4th spotlight model did not update chart and URL");
      await page.keyboard.press("Space");
    }
    await page.click('[data-cmp="reset-view"]');

    await page.evaluate(() => effChange(effCands().map(m => m.name)));
    const many = await page.evaluate(c => ({ lines: document.querySelectorAll(c + " .effg").length, labs: document.querySelectorAll(c + " .effpill").length, leaders: document.querySelectorAll(c + " .effleader").length }), C);
    if (many.lines < 15 || many.labs !== 3 || many.leaders !== 0) bad(`full roster should keep 3 spotlight pills and 0 leader lines: ${JSON.stringify(many)}`);

    await toChart();
    const pair = await page.evaluate(c => { const P = effUI.charts[c].P, near = (x, y) => P.reduce((b, p) => Math.hypot(p.px - x, p.py - y) < Math.hypot(b.px - x, b.py - y) ? p : b).i;
      for (const a of P) for (const b of P) { const d = Math.hypot(a.px - b.px, a.py - b.py); if (a.i >= b.i || d < 6 || d > 18) continue;
        const pos = t => [a.px + (b.px - a.px) * t, a.py + (b.py - a.py) * t];
        if (near(...pos(.3)) === a.i && near(...pos(.7)) === b.i) return [a.i, b.i]; }
      return null; }, C);
    if (!pair) bad("no two close points to test the nearest-point rule on");
    else for (const [t, want] of [[.3, pair[0]], [.7, pair[1]]]) {
      await page.mouse.move(...await at(pair[0], [pair[1], t]));
      const got = (await ui()).hov;
      if (got !== want) bad(`pointer ${t} of the way from point ${pair[0]} to ${pair[1]} got point ${got}, expected ${want}`);
    }
    await away();
    await page.evaluate(() => { state.cmp = window.__cmp; delete window.__cmp; cmpResetModels(); });
    }
    await page.setViewportSize(vp);
  }

  for (const theme of ["dark", "light"]) await page.click(`.themesw button[data-t="${theme}"]`);
  await page.click("#t-board");
  for (const sel of ['#tierchips .chip[aria-pressed="true"]', '#lens button[aria-pressed="true"]', '.themesw button[aria-pressed="true"]']) {
    const el = page.locator(sel).first();
    await el.hover();
    const same = await el.evaluate(e => { const s = getComputedStyle(e); return s.color === s.backgroundColor; });
    if (same) problems.push(`hovering pressed control ${sel} turns its text invisible against its background`);
  }
  await page.close();
  })();
  const snap = p => p.evaluate(() => {
    const bars = document.querySelector(".top").offsetHeight + document.querySelector(".rail").offsetHeight;
    const cards = [...document.querySelectorAll("#p-quad .card[id^='ch-']")].filter(c => c.getClientRects().length);
    const under = cards.filter(c => c.getBoundingClientRect().top <= bars + 16).pop();
    const pressed = s => [...document.querySelectorAll(s)].map(b => `${b.dataset.k || b.dataset.scale || b.dataset.cmp}=${b.getAttribute("aria-pressed")}`).join(" ");
    return { tab: document.documentElement.dataset.tab, panel: document.querySelector(".panel.on").id,
      section: under ? under.id : cards.length ? cards[0].id : null, named: state.sec,
      picks: [...(state.effSel || [])].join("|"), chips: [...document.querySelectorAll("#efflist button[aria-pressed=true]")].map(b => b.dataset.m).sort().join("|"),
      hide: [...state.cmp.hideEff].sort().join(","), linear: state.cmp.linear, pareto: state.cmp.pareto, labels: state.cmp.labels,
      effort: pressed("#cmpeff .chip"), scale: pressed(".seg [data-scale]"), toggles: pressed('#cmp [data-cmp="pareto"], #cmp [data-cmp="labels"]'),
      count: document.querySelector("#effnote").textContent.split(" ")[0], search: location.search };
  });
  const same = (what, a, b, keys) => { for (const k of keys) if (a[k] !== b[k]) problems.push(`${what}: ${k} "${b[k]}" ≠ "${a[k]}"`); };

  enqueue(async () => {
    const a = await fresh(url+"?tab=charts");
    try {
    const def = await snap(a);
    if (!/^\?tab=(charts|compare)$/.test(def.search)) problems.push(`default Compare URL should be ?tab=charts or ?tab=compare, got "${def.search}"`);
    if (def.linear || def.pareto || !def.labels || def.hide) problems.push("comparison defaults are not log scale, no Pareto line, labels on, no level hidden");
    if (await selectChart(a, "effcost")) {
      await a.locator("#efflist button[aria-pressed=true]:visible").first().click();
      const extra = await a.evaluate(() => effCands().find(m => !state.effSel.has(m.name)).name);
      await a.fill("#effq", extra.toUpperCase());
      await a.press("#effq", "Enter");
      const before = (await snap(a)).picks.split("|");
      await a.click("#show-all-models");
      const afterBulk = (await snap(a)).picks.split("|");
      if (!before.every(n => afterBulk.includes(n)) || afterBulk.length <= before.length) problems.push("bulk-adding a group cleared or failed to extend the existing picks");
      if (!afterBulk.includes(extra)) problems.push(`case-insensitive search did not add ${extra}`);
      const level = await a.locator("#cmpeff .chip").first().getAttribute("data-e");
      if (!(await a.locator(`#cmpeff .chip[data-e="${level}"]`).isVisible())) await a.click("#cmpeff-menu summary");
      await a.click(`#cmpeff .chip[data-e="${level}"]`);
      if (await a.getAttribute(`#cmpeff .chip[data-e="${level}"]`, "aria-pressed") !== "false") problems.push("an excluded effort chip is not aria-pressed=false");
      if (await a.locator(`#cmpeff .chip[data-e="${level}"]`).isDisabled()) problems.push("an excluded effort chip reads as unavailable (disabled)");
      await a.click('.seg [data-scale="linear"]');
      await a.click('[data-cmp="pareto"]');
      await a.click('[data-cmp="labels"]');

      await selectChart(a, "efflat");
      await a.locator("#efflist button[aria-pressed=true]:visible").first().click();
      const A = await snap(a);
      if (!/[?&]tab=(charts|compare)\b/.test(A.search)) problems.push(`URL "${A.search}" is missing tab=charts or tab=compare`);
      for (const part of ["chart=efflat", "models=", `hide=${level}`, "scale=linear", "pareto=1", "labels=0"])
        if (!A.search.includes(part)) problems.push(`URL "${A.search}" is missing ${part}`);
      if (A.section !== "ch-efflat") problems.push(`after selecting efflat the section in view is ${A.section}, not ch-efflat`);

      const KEYS = ["tab", "panel", "section", "named", "picks", "chips", "hide", "linear", "pareto", "labels", "effort", "scale", "toggles", "count", "search"];
      for (const n of [1, 2]) {
        const b = await fresh(url + A.search);
        await b.waitForFunction(() => document.querySelector("#ch-efflat")?.getClientRects().length > 0);
        same(`URL round trip ${n}`, A, await snap(b), KEYS);
        if (n === 2) {
          await b.click('.themesw button[data-t="dark"]');
          const tiers = await b.evaluate(() => [...state.tiers].join(","));
          await b.fill("#effq", "zz");
          await b.click(".cmpreset");
          const modelsReset = await snap(b);
          same("reset models keeps view", A, modelsReset, ["hide", "linear", "pareto", "labels"]);
          same("reset models", def, modelsReset, ["picks", "chips", "count"]);
          if (/models=/.test(modelsReset.search)) problems.push("Reset models left model picks in the URL");
          await b.evaluate(() => effChange([...state.effSel].slice(1)));
          const keptPicks = (await snap(b)).picks;
          await b.fill("#effq", "gemini");
          await b.click('[data-cmp="reset-view"]');
          const viewReset = await snap(b);
          if (viewReset.picks !== keptPicks || !viewReset.search.includes("models=")) problems.push("Reset view changed the picked models or their URL");
          if (await b.inputValue("#effq") !== "gemini") problems.push("Reset view cleared the model search");
          same("reset view", def, viewReset, ["hide", "linear", "pareto", "labels", "scale", "toggles"]);
          await b.click(".cmpreset");
          const R = await snap(b);
          same("reset defaults", def, R, ["tab", "picks", "chips", "hide", "linear", "pareto", "labels", "scale", "toggles", "count"]);
          if (R.effort.includes("=false")) problems.push("reset left an effort level excluded");
          if (/models=|hide=|scale=|pareto=|labels=/.test(R.search)) problems.push(`reset left comparison state in the URL: "${R.search}"`);
          if (await b.inputValue("#effq")) problems.push("reset did not clear the model search");
          if (await b.evaluate(() => document.documentElement.getAttribute("data-theme")) !== "dark") problems.push("reset changed the theme");
          if (await b.evaluate(() => [...state.tiers].join(",")) !== tiers) problems.push("reset changed the Board filters");
          await b.evaluate(() => document.activeElement.blur());
          await b.keyboard.press("/");
          if (await b.evaluate(() => document.activeElement.id) !== "effq") problems.push('pressing "/" did not focus the model search');
          await b.keyboard.type("OPEN");
          if (!(await b.locator("#efflist button").count())) problems.push("searching by provider in upper case matched nothing");
          await b.keyboard.press("Escape");
          if (await b.inputValue("#effq") || !(await b.locator("#efflist details[data-group=frontier]").count())) problems.push("Escape did not clear the search and restore grouped results");
        }
        await b.close();
      }

      const known = A.picks.split("|")[0];
      const slugOf = await a.evaluate(n => slug(n), known);
      const c = await fresh(`${url}?tab=nowhere&chart=nope&models=not-a-model,${slugOf}&hide=bogus,${level}&scale=cubic&pareto=maybe&labels=perhaps#ch-efflat`);
      const C = await snap(c);
      if (C.tab !== "quad" || C.section !== "ch-efflat") problems.push(`#ch-efflat link opened ${C.tab} / ${C.section}`);
      if (C.picks !== known || C.hide !== level || C.linear || C.pareto || !C.labels) problems.push(`unknown URL values were not ignored: ${JSON.stringify(C)}`);
      await c.close();

      if (A.picks === def.picks) problems.push("test setup: page a's custom picks did not differ from defaults");
      await a.goto(url + "?tab=charts", { waitUntil: "load" });
      const D = await snap(a);
      if (D.picks !== def.picks) problems.push(`?tab=charts opened the visitor's saved picks "${D.picks}" instead of the defaults "${def.picks}"`);
      await a.evaluate(() => { try { localStorage.removeItem("fb-effpick"); } catch (e) {} });
    }
    } finally { await a.close(); }
  });

  enqueue(async () => {
      const ph = await fresh(url+"?tab=board", { width: 390, height: 844 }, true);
      try {
      await ph.evaluate(() => { scrollTo(0, 1600); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); });
      const pin = await ph.evaluate(() => ({ rail: document.querySelector(".rail").getBoundingClientRect().bottom, tabs: document.querySelector(".tabs").getBoundingClientRect().top }));
      if (!(pin.rail <= 140)) problems.push(`phone: the pinned header and filters end ${Math.round(pin.rail)}px down, over 140`);
      if (!(pin.tabs >= -1)) problems.push("phone: the tab row scrolled out of view");
      if (await ph.locator("#tierchips").isVisible()) problems.push("phone: the tier chips show before Filters is opened");
      await ph.click("#railtog");
      if (!(await ph.locator("#tierchips").isVisible()) || (await ph.getAttribute("#railtog", "aria-expanded")) !== "true") problems.push("phone: Filters did not open the filter panel");
      const fit = await ph.evaluate(() => ({ wrap: document.querySelector(".tablewrap").clientWidth, table: document.querySelector("#board").scrollWidth, cols: [...document.querySelectorAll("#board thead th")].filter(t => t.offsetParent).length }));
      if (fit.table > fit.wrap + 1) problems.push(`phone: the compact Board is ${fit.table}px wide in a ${fit.wrap}px frame`);
      if (fit.cols !== 4) problems.push(`phone: the compact Board shows ${fit.cols} columns, expected rank, model, Index and plan`);
      const multi = await ph.evaluate(() => Object.keys(EFFORT).find(n => EFFORT[n].length > 1 && document.querySelector(`#board tbody tr[data-m="${n}"]`)));
      if (multi) {
        await ph.locator(`#board tbody tr[data-m="${multi}"] .rowbtn`).click();
        const hidden = await ph.evaluate(() => [...document.querySelectorAll("#board tr.det th")].filter(t => !t.offsetParent).length);
        if (hidden) problems.push(`phone: ${hidden} headings in ${multi}'s details are hidden by the compact Board`);
        const detailsFit = await ph.locator("#board .efftab").evaluate(t => {
          const wrap = t.closest(".tablewrap"), d = t.closest(".detbox").getBoundingClientRect(), r = t.getBoundingClientRect();
          const cell = getComputedStyle(t.closest("tr.det > td"));
          return { frame: wrap.clientWidth, board: wrap.scrollWidth, detail: [d.left, d.right], table: [r.left, r.right],
            cellPadding: [cell.paddingLeft, cell.paddingRight] };
        });
        const { frame, board, detail, table } = detailsFit;
        if (board > frame + 1 || table[0] < detail[0] - 1 || table[1] > detail[1] + 1 || table[1] <= table[0]) problems.push(`phone: expanded effort table extends beyond its details or Board frame: ${JSON.stringify(detailsFit)}`);
        await ph.locator(`#board tbody tr[data-m="${multi}"] .rowbtn`).click();
      } else problems.push("phone: no multi-effort model to expand");
      const inlinePrices = await ph.locator("#board td:has(> .pl) > .q.ven").evaluateAll(dots => dots.length && dots.every(dot => {
        const price = document.createRange();
        price.selectNode(dot.previousSibling);
        const r = price.getBoundingClientRect(), mark = dot.getBoundingClientRect();
        return mark.top < r.bottom && mark.bottom > r.top && mark.left >= r.right - 1;
      }));
      if (!inlinePrices) problems.push("phone: Board plan price and provenance dot are not inline");
      await ph.click("#boardcols");
      if ((await ph.evaluate(() => [...document.querySelectorAll("#board thead th")].filter(t => t.offsetParent).length)) <= 4) problems.push("phone: Show every column did not bring the other columns back");
      await ph.click("#t-bench");
      if (await ph.locator("#heatmap").isVisible()) {
        const over = await ph.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (over > 1) problems.push(`phone: Benchmarks #heatmap overflows viewport by ${over}px`);
      } else problems.push("phone: Benchmarks did not open on #heatmap by default");
      if (await ph.locator("#rankview").count()) await ph.click("#rankview");
      else problems.push("phone: Benchmarks has no #rankview button");
      await ph.locator("#benchhost .archive > summary").click();
      const coverage = await ph.evaluate(() => {
        const wrap = document.querySelector(".covwrap");
        wrap.scrollTop = 120;
        const before = wrap.scrollTop;
        wrap.querySelectorAll(".covbtn")[6].click();
        const next = document.querySelector(".covwrap"), list = next.querySelector(".covlist");
        return { before, after: next.scrollTop, archive: document.querySelector("#benchhost .archive").open,
          fits: !!list && list.getBoundingClientRect().width <= next.clientWidth + 1 && list.scrollWidth <= list.clientWidth + 1 };
      });
      if (!coverage.before || coverage.before !== coverage.after || !coverage.archive || !coverage.fits) problems.push(`phone: coverage expansion lost scroll, archive state or fit: ${JSON.stringify(coverage)}`);
      const bar = benchmarkBar(ph);
      if (await bar.count()) {
        const usable = await bar.evaluate(svg => {
          const r = svg.getBoundingClientRect();
          return r.width >= 240 && r.right <= innerWidth + 1;
        });
        if (!usable) problems.push("phone: single-card benchmark chart is too narrow or extends off screen");
        const tipResult = await bar.evaluate(svg => {
          const mark = svg.querySelector("[data-tip]"), tip = document.querySelector("#tip");
          mark.dispatchEvent(new MouseEvent("mouseenter", { clientX: innerWidth - 2, clientY: 200 }));
          const r = tip.getBoundingClientRect(), clamped = r.left >= 0 && r.right <= innerWidth;
          const shown = tip.classList.contains("on");
          document.querySelector("#foot-src").click();
          return shown && clamped && !tip.classList.contains("on");
        });
        if (!tipResult) problems.push("phone: global chart tooltip did not stay on screen or dismiss on tab switch");
      } else problems.push("phone: no single-card benchmark chart to measure");
      } finally { await ph.close(); }
  });
  enqueue(async () => {
      const ps = await fresh(url + "?tab=subscriptions", { width: 390, height: 844 }, true);
      try {
      await ps.click("#sball");
      for (const width of [320, 360, 768, 1024, 390]) {
        await ps.setViewportSize({ width, height: 844 });
        const overflow = await ps.locator("#plantab").evaluate(t => t.scrollWidth - t.parentElement.clientWidth);
        if (overflow > 1 || !await ps.locator('#plantab th[data-k="idx"]').isVisible()) problems.push(`plan table at ${width}px: Index hidden or ${overflow}px overflow`);
      }
      await ps.click("#plancols");
      if (!await ps.locator('#plantab th[data-k="brk"]').isVisible()) problems.push("phone: expanded plan table hides API break-even");
      await ps.click("#plancols");
      await ps.click("#sbd-all > summary");
      await ps.evaluate(() => { state.subCmp.add("claude-pro"); state.subCmp.add("chatgpt-plus"); renderShort(); sbSheet.show(); });
      const sh = await ps.evaluate(() => { const g = document.querySelector("#sbgrid"); return { grouped: g.classList.contains("bya"), over: g.scrollWidth - g.clientWidth, names: g.querySelectorAll(".gpn").length }; });
      if (!sh.grouped || sh.over > 1 || sh.names < 4) problems.push(`phone: the comparison sheet is not grouped by attribute or overflows: ${JSON.stringify(sh)}`);
      await ps.keyboard.press("Shift+Tab");
      if (!(await ps.isVisible("#sbgrid .gmore summary:focus"))) problems.push("phone: reverse tab missed collapsed limits");
      await ps.focus("#sbclose");
      let reached = false;
      for (let i = 0; i < 12 && !reached; i++) { await ps.keyboard.press("Tab"); reached = await ps.evaluate(() => document.activeElement?.tagName === "SUMMARY"); }
      if (!reached) problems.push("phone: Tab never reaches 'Limits, overage and sources' in the comparison sheet");
      else { await ps.keyboard.press("Enter"); if (!(await ps.evaluate(() => document.querySelector("#sbgrid .gmore").open))) problems.push("phone: Enter did not open 'Limits, overage and sources'"); }
      await ps.evaluate(() => {
        window.heightCheck = new Promise(resolve => {
          addEventListener("resize", () => resolve(document.querySelector("#sbgrid .gmore")?.open), { once: true });
        });
      });
      await ps.setViewportSize({ width: 390, height: 740 });
      if (reached && !(await ps.evaluate(() => window.heightCheck))) problems.push("phone: height-only resize collapsed the comparison limits");
      if (reached) {
        await ps.locator("#sbgrid .gmore a").last().focus();
        for (const width of [1100, 390]) {
          await ps.setViewportSize({ width, height: 850 });
          await ps.waitForFunction(w => sbSheet.width === w, width);
          if (!(await ps.locator("#sbgrid .gmore a").last().evaluate(el => el === document.activeElement))) problems.push(`plan source lost focus on resize to ${width}`);
        }
      }
      await ps.setViewportSize({ width: 820, height: 1024 });
      await ps.goto(url + "?tab=subscriptions", { waitUntil: "load" });
      await ps.evaluate(() => {
        state.subCmp = new Set(["claude-pro", "chatgpt-plus", "muse-power", PLANS.find(p => p.fam === "google").id]);
        renderShort();
        sbSheet.show();
      });
      const tablet = await ps.evaluate(() => {
        const grid = document.querySelector("#sbgrid"), sheet = grid.closest(".sb-sheetin");
        const names = new Set([...grid.querySelectorAll(":scope > .gh, :scope > .gp > .gpn")].map(e => e.firstChild.textContent));
        const dots = [...grid.querySelectorAll(".sb-eff [data-tip]")].filter(e => /Muse Wonder Full/.test(e.dataset.tip));
        return { gridOverflow: grid.scrollWidth - grid.clientWidth, sheetOverflow: sheet.scrollWidth - sheet.clientWidth,
          four: names.size === 4,
          unmeasured: dots.length > 0 && dots.every(e => /Cost not measured/.test(e.dataset.tip) && !/A lighter setting scores as high/.test(e.dataset.tip)) };
      });
      if (!tablet.four || tablet.gridOverflow > 1 || tablet.sheetOverflow > 1) problems.push(`tablet: the four-plan Compare sheet overflows or is incomplete: ${JSON.stringify(tablet)}`);
      if (!tablet.unmeasured) problems.push("the Compare sheet mislabels the unmeasured Muse Wonder Full setting");
      } finally { await ps.close(); }
  });

  enqueue(async () => {
    const m = await fresh(url + "?tab=charts&chart=effcost", { width: 390, height: 844 }, true);
    try {
    if (await m.locator("#cmp").isVisible()) problems.push("phone: comparison controls are inline instead of in the sheet");
    const n0 = await m.textContent(".chartmobile .cmpopen .cmpn");
    await m.click(".chartmobile .cmpopen");
    const sheet = await m.evaluate(() => { const s = document.querySelector("#cmp"), r = s.getBoundingClientRect(), h = document.querySelector(".cmphead");
      return { dialog: s.getAttribute("role"), full: r.width >= innerWidth - 1 && r.height >= innerHeight - 1, expanded: document.querySelector(".cmpopen").getAttribute("aria-expanded"),
        head: getComputedStyle(h).position, reset: !!h.querySelector('[data-cmp="reset-models"]'), count: h.querySelector(".cmpn").textContent,
        row: Math.min(...[...document.querySelectorAll("#efflist button")].slice(0, 5).map(b => b.getBoundingClientRect().height)) }; });
    if (sheet.dialog !== "dialog" || !sheet.full || sheet.expanded !== "true") problems.push(`phone: sheet did not open full-screen: ${JSON.stringify(sheet)}`);
    if (sheet.head !== "sticky" || !sheet.reset || sheet.count !== n0) problems.push(`phone: sheet header lacks sticky count/reset: ${JSON.stringify(sheet)}`);
    if (!(sheet.row >= 44)) problems.push(`phone: sheet rows are ${sheet.row}px tall, under 44`);
    if (!(await m.locator(".cmp.open .cmpbody > #efflist:last-child").count())) problems.push("phone: comparison model list does not follow the controls in DOM order");
    await m.locator("#efflist button[aria-pressed='false']:visible").first().click();
    await m.click("#cmpdone");
    const M = await snap(m);
    if (await m.locator("#cmp").isVisible()) problems.push("phone: Done did not close the sheet");
    if (!(await m.locator("#cmp .cmpbody > #efflist[hidden]").count())) problems.push("phone: closing comparison did not restore the model list to the search");
    if (+M.count !== +n0 + 1 || await m.textContent(".chartmobile .cmpopen .cmpn") !== String(+n0 + 1)) problems.push("phone: the Models count did not follow a pick made in the sheet");
    if (M.named !== "effcost" || M.section !== "ch-effcost") problems.push(`phone: after the sheet the section is ${M.named} / ${M.section}, not effcost`);
    for (const pareto of [false, true]) {
      const lay = await m.evaluate(on => {
        state.cmp.pareto = on; renderEffLines();
        const sel = Object.keys(effUI.charts)[0]; effPin(sel, 0);
        const c = effUI.charts[sel], card = c.card.getBoundingClientRect();
        const after = [...c.wrap.children].filter(e => e !== c.plot && e.getClientRects().length).map(e => ({ cls: e.className, top: e.getBoundingClientRect().top }));
        effClose();
        return { shown: !c.card.hidden || card.height > 0, bottom: card.bottom, after };
      }, pareto);
      if (!lay.after.length) problems.push(`phone: no legend under the chart to check (pareto ${pareto})`);
      if (lay.after.length) for (const e of lay.after) if (e.top < lay.bottom - 0.5) problems.push(`phone: pinned card (bottom ${lay.bottom}) covers .${e.cls} (top ${e.top}), pareto ${pareto}`);
    }
    await m.setViewportSize({ width: 360, height: 800 });
    const row1 = await m.evaluate(() => Math.abs(document.querySelector(".brand").getBoundingClientRect().top - document.querySelector(".headtools").getBoundingClientRect().top));
    if (row1 > 12) problems.push(`360px phone: theme switcher wrapped onto a second row (${Math.round(row1)}px below brand)`);
    } finally { await m.close(); }
  });

  await mainPromise;
  await Promise.all(bgDone);
  console.log(`${exportedCount} chart types exported in both themes; desktop/phone visual regressions checked${output ? `; screenshots: ${output}` : ""}`);

  console.log(`${rows} board rows · ${nm} models · ${nPlans} plans · ASOF ${asof}`);
} finally {
  await sharedCtx.close();
  await browser.close();
  server.close();
}
for (const p of problems) console.log("FAIL  " + p);
console.log(problems.length ? `${problems.length} problem(s)` : "smoke test passed");
process.exit(problems.length ? 1 : 0);
