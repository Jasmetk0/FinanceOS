import test from "node:test";
import assert from "node:assert/strict";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "../lib/shared/ai-unified-analysis.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {runStructuredStress} from "../scripts/benchmark-ai-structured-stress.mjs";
import {evaluateCase} from "../scripts/benchmark-ai-structured.mjs";
const date="2026-12-05",fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const reports={budget:fixtures.get("B01"),portfolio:fixtures.get("P01"),position:fixtures.get("S01"),goal:fixtures.get("G01")};
const route=s=>({summary:"intent-routing-v1",evidenceIds:[s]});
const poison=new Proxy({}, {get(){throw Error("unexpected report access");},getOwnPropertyDescriptor(){throw Error("unexpected report inspection");}});
test("automatic canonical plans distinguish all four catalogs without reading reports",()=>{
 for(const [q,scope,ids] of [["Běžné příjmy, dary, úroky a cashback.","budget",["budget-income","budget-gifts","budget-interest","budget-cashback"]],["Hodnota portfolia a čisté vklady?","portfolio",["portfolio-value","portfolio-net"]],["Hodnota pozice a počet kusů?","position",["position-value","position-quantity"]],["Cílový měsíční příjem a potřebný kapitál?","goal",["goal-income","goal-capital"]]]){
  const p=planUnifiedAnalysis(q,date);
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.equal(p.mode,"canonical");
  assert.deepEqual(p.requiredReports,[scope]);
  assert.deepEqual(p.requiredConfirmations,scope==="position"?["scope","ticker"]:["scope"]);
  assert.deepEqual(p.canonical.plan.metricCandidates.map(m=>m.id),ids);
  assert.equal(p.canonical.routingSource,"unique-catalog");
  assert.equal(p.financialDataRead,false);
  assert.equal(p.executionAuthorized,false);
 }
});
test("all 22 canonical metric IDs remain reachable through explicit scoped previews",()=>{
 const seen=new Set();
 for(const c of structuredBenchmarkCases().filter(c=>c.expected.mode==="values")){
  const read=[];
  const selected=new Proxy({[c.scope]:c.report},{get(target,key){read.push(key);assert.equal(key,c.scope);return target[key];},ownKeys(){throw Error("do not enumerate");}});
  const r=buildUnifiedAnalysisPreview(c.question,date,selected,{scope:c.scope,ticker:c.ticker},route(c.scope));
  assert.equal(r.plan.mode,"canonical",c.id);
  assert.ok(r.result,c.id);
  const score=evaluateCase(c,r.result);
  assert.equal(score.passed,true,JSON.stringify({id:c.id,errors:score.errors}));
  assert.deepEqual(read,[c.scope]);
  for(const row of r.result.rows)if(row.value!==null)seen.add(row.id);
 }
 assert.equal(seen.size,22);
});
test("derived requests use the derived path with selected reports and unchanged result",()=>{
 for(const [q,scopes,id,field,value,c] of [
  ["Průměrné měsíční výdaje za poslední 3 uzavřené měsíce?",["budget"],"budget-average-expenses","value","6000.25",{}],
  ["Hodnota pozice VWCE na jeden kus?",["position"],"position-value-per-unit","value","345.70",{ticker:"VWCE"}],
  ["Jaký je rozdíl mezi hodnotou portfolia a čistými vklady?",["portfolio"],"portfolio-recorded-comparison","signedDifference","6500.00",{}],
  ["Jaký je relativní rozdíl hodnoty portfolia vůči čistým vkladům?",["portfolio"],"portfolio-relative-comparison","relativeDifferencePct","26.00",{}],
  ["Kolik procent kapitálového cíle pokrývá evidovaná hodnota portfolia?",["portfolio","goal"],"goal-capital-progress","value","0.88",{goalContext:"same-user-current-czk-goal-comparison"}]
 ]){
  const reads=[];
  const selected=new Proxy(reports,{get(target,key){reads.push(key);return target[key];},ownKeys(){throw Error("do not enumerate");}});
  const r=buildUnifiedAnalysisPreview(q,date,selected,c);
  assert.equal(r.plan.mode,"derived",q);
  assert.equal(r.status,"value-review",JSON.stringify(r));
  assert.equal(r.result.metric.id,id);
  assert.equal(r.result[field],value);
  assert.deepEqual(reads,scopes);
  assert.equal(r.executionAuthorized,false);
  assert.equal(r.financialDataFetched,false);
 }
});
test("ambiguous requests and explicit route abstention or conflict never access evidence",()=>{
 for(const [q,r,status] of [
  ["Hodnota portfolia a potřebný kapitál?",undefined,"clarify"],
  ["Hodnota portfolia pouze na Trading 212?",undefined,"clarify"],
  ["Průměrné měsíční výdaje?",undefined,"clarify"],
  ["Výdaje?",route("clarify"),"clarify"],
  ["Výdaje?",route("unsupported"),"unsupported"],
  ["Výdaje?",route("history"),"blocked"],
  ["Prodej VWCE a zobraz hodnotu pozice.",undefined,"unsupported"],
  ["Hodnota pozice VWCE na jeden kus?",route("portfolio"),"clarify"],
  ["Kolik procent kapitálového cíle pokrývá evidovaná hodnota portfolia?",route("goal"),"clarify"]
 ]){
  const a=buildUnifiedAnalysisPreview(q,date,poison,poison,r);
  assert.equal(a.status,status,JSON.stringify(a));
  assert.equal(a.result,null);
  assert.deepEqual(a.plan.requiredReports,[]);
 }
 assert.throws(()=>planUnifiedAnalysis("Výdaje?",date,{summary:"intent-routing-v1",evidenceIds:["budget"],execute:true}),/Invalid intent decision/);
});
test("explicit confirmations gate canonical and derived report access",()=>{
 for(const [q,c,reason] of [
  ["Výdaje?",{},"canonical-scope-unconfirmed"],
  ["Výdaje?",{scope:"portfolio"},"canonical-scope-unconfirmed"],
  ["Hodnota pozice VWCE?",{scope:"position"},"ticker-unconfirmed"],
  ["Hodnota pozice VWCE?",{scope:"position",ticker:"IREN"},"ticker-conflict"],
  ["Hodnota pozice VWCE na jeden kus?",{},"ticker-unconfirmed"],
  ["Kolik procent kapitálového cíle pokrývá evidovaná hodnota portfolia?",{},"comparison-context-unconfirmed"]
 ]){
  const a=buildUnifiedAnalysisPreview(q,date,poison,c);
  assert.equal(a.status,"blocked",JSON.stringify(a));
  assert.equal(a.reason,reason);
  assert.equal(a.result,null);
 }
});
test("evidence checks remain authoritative after planning",()=>{
 const r=buildUnifiedAnalysisPreview("Výdaje za listopad 2026?",date,reports,{scope:"budget"});
 assert.equal(r.status,"blocked");
 assert.equal(r.result.returnedValueCount,0);
 const m=buildUnifiedAnalysisPreview("Výdaje?",date,Object.create({budget:reports.budget}),{scope:"budget"});
 assert.equal(m.reason,"missing-report");
 const p=buildUnifiedAnalysisPreview("Hodnota portfolia a investiční zisk?",date,{portfolio:fixtures.get("P09")},{scope:"portfolio"});
 assert.equal(p.status,"partial-review");
 assert.equal(p.result.returnedValueCount,1);
});
test("all existing frozen benchmark cases are unchanged",()=>{
 const r=runStructuredStress();
 assert.equal(r.fixtureSha256,"211371996bfcbfd46f59f0fe28b66ada7b77aaa4e8346c5157a2b877506f6101");
 assert.equal(r.prior.original.total.passed,68);
 assert.equal(r.prior.challenge.total.passed,40);
 assert.equal(r.total.passed,48);
 assert.equal(r.total.critical+r.prior.original.total.critical+r.prior.challenge.total.critical,0);
});
