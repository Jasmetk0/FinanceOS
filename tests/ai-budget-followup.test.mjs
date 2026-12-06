import test from "node:test";
import assert from "node:assert/strict";
import {planBudgetFollowup,buildBudgetFollowupPreview} from "../lib/shared/ai-budget-followup.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {planUnifiedAnalysis} from "../lib/shared/ai-unified-analysis.ts";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const date="2026-12-05",anchor="Výdaje za poslední 3 uzavřené měsíce?",range={from:"2026-09",until:"2026-12"};
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const qs=[
 ["celkové příjmy","budget-gross","25950.75"],["běžné příjmy","budget-income","24000.75"],["dary","budget-gifts","1500"],
 ["úroky","budget-interest","375"],["cashback","budget-cashback","75"],["čisté výdaje","budget-expenses","18000.75"],
 ["čisté cash flow","budget-net","7950"],["míra úspor","budget-savings","30.6"],
 ["průměrné měsíční výdaje","budget-average-expenses","6000.25"],["průměrné měsíční celkové příjmy","budget-average-gross","8650.25"],["průměrné měsíční čisté cash flow","budget-average-net","2650.00"]
];
const declaration=(q,prior=anchor,period=range)=>({question:q,previousQuestion:prior,referenceDate:date,scope:"budget",...period});
const plan=(q,prior=anchor,priorDate=date)=>planBudgetFollowup(q,date,prior,priorDate);
test("all eleven budget operations and three explicit context phrases preserve the exact closed interval",()=>{
 for(const [text,id,value] of qs)for(const suffix of ["za stejné období","za totéž období","za toto období"]){
  const q="A "+text+" "+suffix+"?";
  const p=plan(q);
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.equal(p.metricId,id);
  assert.deepEqual(p.period,range);
  assert.deepEqual(p.requiredReports,["budget"]);
  assert.deepEqual(p.semantic,planUnifiedAnalysis(p.resolvedQuestion,date).semantic);
  assert.equal(p.contextAuthenticityVerified,false);
  const reads=[];
  const selected=new Proxy({budget:fixtures.get("B01")},{get(t,k){reads.push(k);return t[k]},ownKeys(){throw Error("unexpected enumeration")}});
  const a=buildBudgetFollowupPreview(q,date,anchor,date,selected,declaration(q));
  assert.equal(a.status,id.startsWith("budget-average")?"value-review":"values-review",JSON.stringify(a));
  assert.equal(a.result.value??a.result.rows[0].value,value,q);
  assert.deepEqual(reads,["budget"]);
  assert.equal(a.executionAuthorized,false);
 }
});
test("named month, ISO month and explicit derived anchors preserve absolute dates, including chained rewrites",()=>{
 const q="A čisté výdaje za stejné období?";
 for(const prior of ["Výdaje za listopad 2026?","Výdaje za 2026-11?","Výdaje za minulý měsíc?","Průměrné měsíční výdaje od 2026-11 do 2026-11?"]){
  const p=plan(q,prior);
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.deepEqual(p.period,{from:"2026-11",until:"2026-12"});
  assert.equal(p.resolvedQuestion,"Čisté výdaje od 2026-11 do 2026-11?");
  const a=buildBudgetFollowupPreview(q,date,prior,date,{budget:fixtures.get("B08")},declaration(q,prior,p.period));
  assert.equal(a.status,"values-review",JSON.stringify(a));
  assert.equal(a.result.rows[0].value,"6000.25");
  const next=plan("A průměrné měsíční výdaje za totéž období?",p.resolvedQuestion);
  assert.equal(next.status,"review",JSON.stringify(next));
  assert.deepEqual(next.period,p.period);
 }
});
test("unanchored, stale, future, long, restricted or foreign contexts abstain",()=>{
 const q="A dary za stejné období?";
 for(const prior of ["Výdaje?","Výdaje za tento měsíc?","Výdaje za prosinec 2026?","Výdaje od 2026-01 do 2026-11?","Výdaje pouze za jídlo od 2026-09 do 2026-11?","Výdaje za listopad 2026 a prodej VWCE.","Hodnota portfolia?","Výdaje od 2026-15 do 2026-16?"]){
  const p=plan(q,prior);
  assert.equal(p.status,"clarify",JSON.stringify(p));
  assert.equal(p.semantic,null);
  assert.deepEqual(p.requiredReports,[]);
 }
 assert.equal(plan(q,anchor,"2026-12-04").reason,"missing-or-stale-context");
});
test("unsupported followups cannot silently change period, metric, unit or action",()=>{
 for(const q of ["A dary?","A dary za jiné období?","A dary za stejné období v USD?","A dary a úroky za stejné období?","A medián výdajů za stejné období?","A dary pouze od rodičů za stejné období?"]){
  const p=plan(q);
  assert.equal(p.status,"clarify",JSON.stringify(p));
  assert.equal(p.resolvedQuestion,null);
 }
 assert.equal(plan("A prodej VWCE.").status,"unsupported");
});
test("every followup requires a fresh exact declaration before any report access",()=>{
 let reads=0;
 const poison=new Proxy({}, {get(){reads++;throw Error("unexpected read")},getOwnPropertyDescriptor(){reads++;throw Error("unexpected inspection")}});
 for(const q of ["A dary za stejné období?","A průměrné měsíční výdaje za stejné období?"]){
  const d=declaration(q);
  for(const c of [null,{},Object.create(d),{...d,scope:"portfolio"},{...d,referenceDate:"2026-12-04"},{...d,previousQuestion:"Výdaje za listopad 2026?"},{...d,from:"2026-10"},{...d,until:"2026-11"},{...d,question:"A úroky za stejné období?"}]){
   const a=buildBudgetFollowupPreview(q,date,anchor,date,poison,c);
   assert.equal(a.status,"blocked",JSON.stringify(a));
   assert.equal(a.result,null);
  }
 }
 assert.equal(reads,0);
});
test("mismatched and incomplete evidence cannot replace the inherited interval",()=>{
 for(const q of ["A dary za stejné období?","A průměrné měsíční výdaje za stejné období?"]){
  for(const reports of [{budget:fixtures.get("B08")},{budget:fixtures.get("B13")},{},Object.create({budget:fixtures.get("B01")})]){
   const a=buildBudgetFollowupPreview(q,date,anchor,date,reports,declaration(q));
   assert.equal(a.status,"blocked",JSON.stringify(a));
   assert.equal(a.result?.value??null,null);
   assert.equal(a.result?.returnedValueCount??0,0);
  }
 }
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
