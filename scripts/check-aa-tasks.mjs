#!/usr/bin/env node
/* Validate the isolated AA task snapshot. Pure numeric validation + exact
   source-extract parity; no network, API keys or inferred missing values. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
const root=join(dirname(fileURLToPath(import.meta.url)),"..");
const source=JSON.parse(readFileSync(join(root,"docs/aa-task-source-2026-11-30.json"),"utf8"));
export function checkAATasks(html){
  const errors=[], fail=s=>errors.push("AA_TASK_SNAPSHOT: "+s);
  const match=html.match(/const AA_TASK_SNAPSHOT = (\{[^\n]+\});/);
  if(!match) return ["AA_TASK_SNAPSHOT: missing embedded source snapshot"];
  let data; try{data=JSON.parse(match[1]);}catch{return ["AA_TASK_SNAPSHOT: invalid JSON"];} 
  if(!isDeepStrictEqual(data,source)) fail("embedded data differs from the checked-in primary-source extract");
  if(data.source!=="https://artificialanalysis.ai/models") fail("unexpected primary source");
  if(data.indexVersion!=="5.0.2"||data.boardIndexVersion!=="5.0.1") fail("snapshot versions must be explicit; do not join unlike Index versions");
  if(!/^2026-11-30T/.test(data.observedAt)||!Number.isFinite(Date.parse(data.observedAt))) fail("invalid observation timestamp");
  if(!/^[a-f0-9]{64}$/.test(data.sourceRawSha256||"")) fail("missing raw export fingerprint");
  if(!Array.isArray(data.rows)) return errors.concat("AA_TASK_SNAPSHOT: rows must be an array");
  if(data.rows.length!==data.sourceScoredCount-data.excluded.length) fail("scored source count minus explicit exclusions does not match row count");
  const seen=new Set(),slugs=new Set(),levels=new Set(["max","xhigh","high","medium","low"]);
  const finite=(n,at)=>{if(typeof n!=="number"||!Number.isFinite(n)||n<0)fail(at+" must be finite and nonnegative");};
  const close=(a,b)=>Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(a),Math.abs(b));
  const sum=(o,total,parts,at)=>{if(parts.every(k=>o[k]!=null)&&o[total]!=null&&!close(o[total],parts.reduce((s,k)=>s+o[k],0)))fail(at+" components do not sum to "+total);};
  for(const r of data.rows){
    const at=r.name||r.id||"unnamed";
    if(seen.has(r.id))fail(at+" duplicate source id");seen.add(r.id);
    if(slugs.has(r.slug))fail(at+" duplicate source slug");slugs.add(r.slug);
    if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(r.id||"")||!/^[-a-z0-9]+$/.test(r.slug||"")||!/^[-a-z0-9]+$/.test(r.release?.slug||""))fail(at+" missing exact source identity");
    if(!r.name||!r.creator?.name||typeof r.isOpenWeights!=="boolean")fail(at+" missing model metadata");
    if(r.name==="GPT-6 Luna (Non-reasoning)"||r.slug==="gpt-6-luna-non-reasoning")fail("owner-excluded Luna non-reasoning row");
    if(r.effort!=null&&(!levels.has(r.effort.slug)||!r.effort.label||!Number.isFinite(r.effort.level)))fail(at+" invalid explicit effort");
    finite(r.intelligenceIndex,at+" intelligence");
    if(r.intelligenceIndexTimePerTask!=null)finite(r.intelligenceIndexTimePerTask,at+" time seconds");
    const t=r.intelligenceIndexOutputTokensPerTask;
    if(t!=null){for(const k of ["output","answer","reasoning"])finite(t[k],at+" tokens "+k);sum(t,"output",["answer","reasoning"],at+" tokens");}
    for(const [label,c]of [["total cost",r.intelligenceIndexCost],["cost/task",r.intelligenceIndexCostPerTask?.cost]]){
      if(c==null)continue;
      for(const k of ["total","input","nonCacheInput","cacheRead","cacheWrite","output","reasoning","answer"])if(c[k]!=null)finite(c[k],at+" "+label+" "+k);
      finite(c.total,at+" "+label+" total");
      sum(c,"total",["input","output"],at+" "+label);sum(c,"input",["nonCacheInput","cacheRead","cacheWrite"],at+" "+label);sum(c,"output",["reasoning","answer"],at+" "+label);
    }
    const evals=r.intelligenceIndexCostPerTask?.evaluations;
    if(evals){
      if(!evals.some(e=>e.slug==="terminalbench-4-1")||evals.some(e=>e.slug==="terminalbench-4-0"))fail(at+" per-task suite is not the captured v5.0.2 suite");
      for(const e of evals)finite(e.weightedCostPerTask,at+" "+e.slug);
      if(!close(evals.reduce((s,e)=>s+e.weightedCostPerTask,0),r.intelligenceIndexCostPerTask.cost.total))fail(at+" weighted evaluation costs do not sum to cost/task");
    }
  }
  return errors;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const html=readFileSync(process.argv[2]||join(root,"index.html"),"utf8"),errors=checkAATasks(html);
 errors.forEach(e=>console.error(e));console.log(`AA task snapshot: ${source.rows.length} variants · ${errors.length} error(s)`);process.exit(errors.length?1:0);
}
