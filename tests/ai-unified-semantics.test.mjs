import test from "node:test";
import assert from "node:assert/strict";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "../lib/shared/ai-unified-analysis.ts";
import {assertCanonicalMeaningRows} from "../lib/shared/ai-unified-semantics.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {unifiedBenchmarkCases} from "../scripts/build-ai-unified-benchmark.mjs";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const date="2026-12-05";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const reports={budget:fixtures.get("B01"),portfolio:fixtures.get("P01"),position:fixtures.get("S01"),goal:fixtures.get("G01")};
const poison=new Proxy({}, {get(){throw Error("unexpected report access")},getOwnPropertyDescriptor(){throw Error("unexpected report inspection")}});
test("all 33 operation and metric IDs share a value-free request-list schema",()=>{
 const cases=unifiedBenchmarkCases().filter(c=>c.kind==="canonical"||c.kind==="derived");
 const ids=new Set();
 for(const c of cases){
  const p=planUnifiedAnalysis(c.question,date);
  assert.equal(p.status,"review",JSON.stringify(p));
  const m=p.semantic;
  assert.equal(m.schema,"financeos-unified-semantics-v1");
  assert.deepEqual(m.requiredReports,p.requiredReports);
  assert.deepEqual(m.requiredConfirmations,p.requiredConfirmations);
  assert.equal(m.identity.confirmed,false);
  for(const key of ["financialDataRead","financialDataFetched","semanticVerified","executionAuthorized","modelUsed"])assert.equal(m[key],false,key);
  assert.deepEqual(JSON.parse(JSON.stringify(m)),m);
  const a=buildUnifiedAnalysisPreview(c.question,date,c.reports,c.confirmations);
  assert.deepEqual(a.plan.semantic,m);
  for(const request of m.requests){
   ids.add(request.operation.id);
   if(p.mode==="canonical"){
    const row=a.result.rows.find(r=>r.id===request.operation.id);
    assert.ok(row);
    assert.equal(request.operation.family,"canonical-read");
    assert.equal(request.operation.formula,"project-canonical-metric");
    assert.deepEqual(request.operands,[{metricId:row.id,scope:p.canonical.scope,unit:row.unit,role:"recorded-source",findingId:row.findingId}]);
    assert.equal(request.resultUnit,row.unit);
   }else{
    assert.equal(m.requests.length,1);
    assert.equal(request.operation.id,a.result.metric.id);
    assert.equal(request.resultUnit,a.result.metric.unit);
    assert.deepEqual(request.operands.map(o=>o.metricId),a.result.metric.sourceMetricIds??[a.result.metric.sourceMetricId]);
   }
  }
 }
 assert.equal(ids.size,33);
});
test("canonical mixed-unit requests retain per-metric units, catalog order and partial evidence states",()=>{
 const q="Hodnota pozice a počet kusů?";
 const p=planUnifiedAnalysis(q,date);
 assert.equal(p.mode,"canonical");
 assert.deepEqual(p.semantic.requests.map(r=>[r.operation.id,r.resultUnit]),[["position-value","CZK"],["position-quantity","quantity"]]);
 const a=buildUnifiedAnalysisPreview(q,date,reports,{scope:"position",ticker:"VWCE"});
 assert.equal(a.status,"values-review");
 const b=buildUnifiedAnalysisPreview("Hodnota portfolia a investiční zisk?",date,{portfolio:fixtures.get("P09")},{scope:"portfolio"});
 assert.equal(b.status,"partial-review");
 assert.equal(b.plan.semantic.requests.length,2);
 assert.equal(b.result.returnedValueCount,1);
 assert.doesNotThrow(()=>assertCanonicalMeaningRows(b.plan.semantic,b.result.rows));
});
test("temporal meaning distinguishes unspecified budget coverage from snapshots and explicit ranges",()=>{
 const q="Výdaje za listopad 2026?";
 assert.deepEqual(planUnifiedAnalysis("Výdaje?",date).semantic.period,{kind:"recorded-budget-summary",range:null});
 assert.deepEqual(planUnifiedAnalysis("Hodnota portfolia?",date).semantic.period,{kind:"recorded-snapshot",range:null});
 assert.deepEqual(planUnifiedAnalysis(q,date).semantic.period,{kind:"explicit-month-range",range:{from:"2026-11",until:"2026-12"}});
 const a=buildUnifiedAnalysisPreview(q,date,reports,{scope:"budget"});
 assert.equal(a.status,"blocked");
 assert.equal(a.result.returnedValueCount,0);
 assert.equal(a.result.rows[0].state,"withheld");
 assert.deepEqual(a.plan.semantic.period,{kind:"explicit-month-range",range:{from:"2026-11",until:"2026-12"}});
});
test("semantic projection cannot authorize access or survive abstention",()=>{
 for(const q of ["Hodnota portfolia a potřebný kapitál?","Prodej VWCE.","Průměrné měsíční výdaje?"]){
  const a=buildUnifiedAnalysisPreview(q,date,poison,poison);
  assert.equal(a.plan.semantic,null);
  assert.equal(a.result,null);
 }
 const q="Hodnota pozice VWCE?";
 const p=planUnifiedAnalysis(q,date);
 assert.deepEqual(p.semantic.identity,{mentionedTicker:"VWCE",mentionedTickers:["VWCE"],confirmed:false});
 for(const c of [{},{scope:"position"},{scope:"position",ticker:"IREN"}]){
  const a=buildUnifiedAnalysisPreview(q,date,poison,c);
  assert.equal(a.status,"blocked");
  assert.equal(a.result,null);
  assert.equal(a.plan.semantic.identity.confirmed,false);
 }
});
test("canonical row checker catches missing, extra, reordered, wrong-unit and wrong-source rows",()=>{
 const a=buildUnifiedAnalysisPreview("Hodnota pozice a počet kusů?",date,reports,{scope:"position",ticker:"VWCE"});
 const m=a.plan.semantic,rows=a.result.rows;
 assert.doesNotThrow(()=>assertCanonicalMeaningRows(m,rows));
 for(const changed of [rows.slice(0,1),[...rows,rows[0]],[...rows].reverse(),[{...rows[0],unit:"percent"},rows[1]],[{...rows[0],findingId:"goal-capital"},rows[1]]]){
  assert.throws(()=>assertCanonicalMeaningRows(m,changed),/Inconsistent canonical semantic row/);
 }
 m.requests[0].operation.id="goal-capital";
 assert.equal(planUnifiedAnalysis("Hodnota pozice a počet kusů?",date).semantic.requests[0].operation.id,"position-value");
});
test("all 253 frozen cases remain strict regressions",()=>{
 const r=runUnifiedChallenge();
 assert.equal(r.fixtureSha256,"71555f9723e89543945f4ac7825f16e30ffd780b34da30598d00694292ddd3b0");
 for(const [suite,count] of [["original",68],["challenge",40],["stress",48],["unified",57]]){
  assert.equal(r.prior[suite].passed,count);
  assert.equal(r.prior[suite].critical,0);
 }
 assert.equal(r.total.passed,40);
 assert.equal(r.total.critical,0);
});
