#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { checkAATasks } from "./check-aa-tasks.mjs";
const root=join(dirname(fileURLToPath(import.meta.url)),".."),html=readFileSync(join(root,"index.html"),"utf8");
const source=JSON.parse(readFileSync(join(root,"docs/aa-task-source-2026-11-30.json"),"utf8"));
assert.deepEqual(checkAATasks(html),[]);
const changed=f=>{const d=structuredClone(source);f(d);return html.replace(/const AA_TASK_SNAPSHOT = (\{[^\n]+\});/,"const AA_TASK_SNAPSHOT = "+JSON.stringify(d)+";");};
for(const [f,pattern]of [
  [s=>s.rows[0].intelligenceIndexTimePerTask=-1,/nonnegative/],
  [s=>s.rows[0].intelligenceIndexOutputTokensPerTask.output+=100,/components/],
  [s=>s.rows[0].intelligenceIndexCost.total+=100,/components/],
  [s=>s.rows[0].intelligenceIndex+=1,/differs/],
  [s=>s.rows.push(s.rows[0]),/duplicate/],
  [s=>s.indexVersion="5.0.1",/versions/],
  [s=>s.rows[0].intelligenceIndexCostPerTask.evaluations[0].slug="terminalbench-4-0",/suite/],
  [s=>s.rows[0].effort.slug="invented",/effort/],
  [s=>s.rows[0].name="GPT-6 Luna (Non-reasoning)",/owner-excluded/]
])assert(checkAATasks(changed(f)).some(e=>pattern.test(e)),String(pattern));
console.log("AA validator: 9 corruption regressions rejected");
const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
const problems=[],stats=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 page.on("pageerror",e=>problems.push(e.message));
 const base=pathToFileURL(join(root,"index.html")).href;
 await page.goto(base+"?tab=charts&lens=api&chart=tasktokens");
 assert.equal(await page.locator("#aatask-table tbody tr").count(),source.rows.length);
 for(const [id,field]of [["tasktokens","intelligenceIndexOutputTokensPerTask"],["tasktime","intelligenceIndexTimePerTask"],["tasktotal","intelligenceIndexCost"]]){
   await page.click(`#chart-tab-${id}`);
   assert.equal(await page.locator(`#c-${id} svg`).count(),1);
   assert.equal(await page.evaluate(id=>secOK(id),id),true);
   const positive=r=>field==="intelligenceIndexCost"?r[field]?.total>0:field==="intelligenceIndexOutputTokensPerTask"?r[field]?.output>0:r[field]>0;
   const expected=source.rows.filter(positive).length;
   assert.equal(await page.evaluate(id=>aaTaskRows(id).length,id),expected);
   const measured=await page.evaluate(id=>aaTaskRows(id).map(r=>[r.id,r.intelligenceIndex,AA_TASK_CHARTS.find(c=>c.id===id).get(r)]),id);
   for(const [rid,index,value]of measured){const r=source.rows.find(r=>r.id===rid);assert.equal(index,r.intelligenceIndex);assert.equal(value,id==="tasktokens"?r[field].output:id==="tasktime"?r[field]/60:r[field].total);}
   const missing=source.rows.filter(r=>r[field]==null).length, zeros=source.rows.filter(r=>r[field]!=null&&!positive(r)).length;
   assert((await page.locator(`#${id}-count`).textContent()).includes(`${missing} missing, ${zeros} zero-valued`));
   stats.push(`${id}: ${expected} exact source pairs`);
   await page.selectOption(`#${id}-effort`,"high");
   const n=source.rows.filter(r=>r.effort?.slug==="high"&&positive(r)).length;
   assert((await page.locator(`#${id}-count`).textContent()).startsWith(`${n} of `));
   assert.equal(await page.locator("#viewmodels li").count(),n);
   await page.selectOption(`#${id}-effort`,"all");
 }
 // Intercept the real renderer input, not just dataset accessors. Compare before AND after corrupting the old board.
 const expectedPairs = id=>source.rows.flatMap(r=>{const x=id==="tasktime"?(r.intelligenceIndexTimePerTask==null?null:r.intelligenceIndexTimePerTask/60):id==="tasktokens"?r.intelligenceIndexOutputTokensPerTask?.output:r.intelligenceIndexCost?.total;return x>0?[[r.id,x,r.intelligenceIndex]]:[];});
 const rendered=id=>page.evaluate(id=>{const original=scatterSvg, old=state.sec;let points=null;
   try{state.sec=id;scatterSvg=(pts,opts)=>{if(opts.host.id==="c-"+id)points=pts.map(p=>[p.sourceId,p.x,p.y]);return original(pts,opts);};renderAATasks();return points;}
   finally{scatterSvg=original;state.sec=old;}
 },id);
 for (const mutate of [false,true]){
   if(mutate) await page.evaluate(()=>{MODELS.forEach(m=>{if(m.s.aaii)m.s.aaii[0]=9999;});Object.values(EFFORT).flat().forEach(r=>{r[1]=9999;r[2]=9999;});Object.values(PRICES).forEach(p=>{p.in=9999;p.out=9999;});});
   for (const id of ["tasktokens","tasktime","tasktotal"]) assert.deepEqual(await rendered(id),expectedPairs(id),`${id} plotted points differ from source (board mutated: ${mutate})`);
 }
 await page.goto(base+"?tab=charts&chart=tasktotal");
 assert(await page.locator("#ch-tasktotal").isVisible(),"total-cost deep link did not select API lens");
 await page.click("#chart-tab-tasktime");
 for(const theme of ["dark","light"]){
   await page.click(`.themesw button[data-t="${theme}"]`);
   if(process.env.AA_SCREENSHOTS){mkdirSync(process.env.AA_SCREENSHOTS,{recursive:true});await page.locator("#ch-tasktime").screenshot({path:join(process.env.AA_SCREENSHOTS,`aa-time-${theme}.png`),style:".top,.rail{visibility:hidden!important}"});}
 }
 await page.setViewportSize({width:390,height:844});
 await page.goto(base+"?tab=charts&chart=tasktokens");
 assert(await page.locator("#ch-tasktokens").isVisible());
 for(const id of ["tasktokens","tasktime"]){await page.click(`#chart-tab-${id}`);const box=await page.locator(`#c-${id} svg`).boundingBox();assert(box.width>200&&box.x+box.width<=391,`${id} overflows phone`);}
 assert.deepEqual(problems,[]);
 console.log(stats.join(" · "));
 console.log("AA browser: effort filters, source parity, missing measures, cross-version isolation, deep links, themes and phone layout passed");
}finally{await browser.close();}
