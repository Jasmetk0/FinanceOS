import test from "node:test";
import assert from "node:assert/strict";
import {planPortfolioFollowup,buildPortfolioFollowupPreview} from "../lib/shared/ai-portfolio-followup.ts";
import {planUnifiedAnalysis} from "../lib/shared/ai-unified-analysis.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {buildPortfolioAnalysis} from "../lib/shared/ai-portfolio-evidence.ts";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const date="2026-12-05",anchor="Hodnota portfolia?";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const report=fixtures.get("P01");
const declaration=(q,prior=anchor)=>({question:q,previousQuestion:prior,referenceDate:date,scope:"portfolio"});
const plan=(q,prior=anchor,priorDate=date)=>planPortfolioFollowup(q,date,prior,priorDate);
const cases=[
 ["hodnota portfolia","portfolio-value","31500"],["celkové vklady","portfolio-deposits","30000"],
 ["výběry","portfolio-withdrawals","5000"],["čisté vklady","portfolio-net","25000"],
 ["externí odměny","portfolio-rewards","200"],["kapitál pro výpočet výkonnosti","portfolio-capital","25200"],
 ["investiční zisk","portfolio-profit","6300"],["jednoduchá výnosnost","portfolio-rate","25"]
];
test("sixteen canonical followup combinations retain separate financial meanings",()=>{
 for(const [phrase,id,value] of cases)for(const suffix of [""," u tohoto portfolia"]){
  const q="A "+phrase+suffix+"?";
  const p=plan(q);
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.equal(p.metricId,id);
  assert.deepEqual(p.semantic,planUnifiedAnalysis(p.resolvedQuestion,date).semantic);
  assert.deepEqual(p.semantic.period,{kind:"recorded-snapshot",range:null});
  assert.deepEqual(p.requiredReports,["portfolio"]);
  assert.deepEqual(p.requiredConfirmations,["scope"]);
  assert.equal(p.contextAuthenticityVerified,false);
  const reads=[];
  const selected=new Proxy({portfolio:report},{get(t,k){reads.push(k);return t[k]},ownKeys(){throw Error("unexpected enumeration")}});
  const a=buildPortfolioFollowupPreview(q,date,anchor,date,selected,declaration(q));
  assert.equal(a.status,"values-review",JSON.stringify(a));
  assert.deepEqual(a.result.rows.map(r=>[r.id,r.value]),[[id,value]]);
  assert.deepEqual(reads,["portfolio"]);
  assert.equal(a.executionAuthorized,false);
 }
});
test("four explicit comparisons preserve direction and the relative denominator",()=>{
 for(const [phrase,relative,reverse,value] of [
  ["korunový rozdíl hodnoty portfolia vůči čistým vkladům",false,false,"6500.00"],
  ["korunový rozdíl čistých vkladů vůči hodnotě portfolia",false,true,"-6500.00"],
  ["relativní rozdíl hodnoty portfolia vůči čistým vkladům",true,false,"26.00"],
  ["relativní rozdíl čistých vkladů vůči hodnotě portfolia",true,true,"-20.63"]
 ]){
  const q="A "+phrase+"?",p=plan(q);
  assert.equal(p.status,"review",JSON.stringify(p));
  const ids=reverse?["portfolio-net","portfolio-value"]:["portfolio-value","portfolio-net"];
  assert.deepEqual(p.semantic.requests[0].operands.map(o=>o.metricId),ids);
  const a=buildPortfolioFollowupPreview(q,date,anchor,date,{portfolio:report},declaration(q));
  assert.equal(a.status,"value-review",JSON.stringify(a));
  assert.equal(relative?a.result.relativeDifferencePct:a.result.signedDifference,value);
  if(relative)assert.equal(a.result.metric.baselineMetricId,ids[1]);
  assert.equal(a.result.relation,reverse?"second-greater":"first-greater");
 }
});
test("short comparisons inherit only the explicitly recognized operand pair and order",()=>{
 for(const [prior,expected] of [["Jaký je rozdíl mezi čistými vklady a hodnotou portfolia?","-20.63"],["Jaký je rozdíl mezi hodnotou portfolia a čistými vklady?","26.00"]]){
  const q="A relativní rozdíl?",p=plan(q,prior);
  assert.equal(p.status,"review",JSON.stringify(p));
  const a=buildPortfolioFollowupPreview(q,date,prior,date,{portfolio:report},declaration(q,prior));
  assert.equal(a.status,"value-review");
  assert.equal(a.result.relativeDifferencePct,expected);
  const next=plan("A korunový rozdíl?",p.resolvedQuestion);
  assert.equal(next.status,"review");
  assert.deepEqual(next.semantic.requests[0].operands.map(o=>o.metricId),p.semantic.requests[0].operands.map(o=>o.metricId));
 }
 for(const prior of [anchor,"Investiční zisk?","Hodnota portfolia a čisté vklady?"])assert.equal(plan("A relativní rozdíl?",prior).status,"clarify");
});
test("chaining uses fresh evidence rather than prior numerical results",()=>{
 const q="A investiční zisk?",p=plan(q);
 assert.equal(p.status,"review");
 const a=buildPortfolioFollowupPreview(q,date,anchor,date,{portfolio:report},declaration(q));
 assert.equal(a.result.rows[0].value,"6300");
 const next="A jednoduchá výnosnost?";
 const fresh=buildPortfolioAnalysis({accountCount:1,accountsWithoutCapitalEvidence:0,staleValuationCount:0,unclassifiedFlowCount:0,currentValueCzk:55000,depositsCzk:50000,withdrawalsCzk:0,netContributedCzk:50000,externalRewardsCzk:0,performanceExternalCapitalCzk:50000,estimatedProfitCzk:5000,simpleReturnPct:10,performanceStatus:"complete"});
 const b=buildPortfolioFollowupPreview(next,date,p.resolvedQuestion,date,{portfolio:fresh},declaration(next,p.resolvedQuestion));
 assert.equal(b.status,"values-review",JSON.stringify(b));
 assert.equal(b.result.rows[0].value,"10");
});
test("restricted, stale and foreign anchors and unsupported followups abstain",()=>{
 for(const prior of ["Hodnota portfolia pouze na Trading 212?","Hodnota portfolia za rok 2025?","Hodnota pozice VWCE?","Výdaje?","Hodnota portfolia a potřebný kapitál?","Hodnota portfolia a pak ji prodej."]){
  assert.equal(plan("A čisté vklady?",prior).status,"clarify",prior);
 }
 assert.equal(plan("A čisté vklady?",anchor,"2026-12-04").reason,"missing-or-stale-context");
 for(const q of ["A výnosnost?","A jednoduchá výnosnost v Kč?","A čisté vklady jen u brokera?","A čisté vklady za minulý měsíc?","A investiční zisk po zdanění?","A kolik mám kusů?","A jaké je XIRR?"]){
  const p=plan(q);
  assert.equal(p.status,"clarify",q);
  assert.equal(p.semantic,null);
 }
 assert.equal(plan("A prodej VWCE.").status,"unsupported");
});
test("fresh declarations gate all report access including derived comparisons",()=>{
 let reads=0;
 const poison=new Proxy({}, {get(){reads++;throw Error("unexpected read")},getOwnPropertyDescriptor(){reads++;throw Error("unexpected inspection")}});
 for(const q of ["A čisté vklady?","A relativní rozdíl hodnoty portfolia vůči čistým vkladům?"]){
  const d=declaration(q);
  for(const c of [null,{},Object.create(d),{...d,scope:"budget"},{...d,referenceDate:"2026-12-04"},{...d,previousQuestion:"Čisté vklady?"},{...d,question:"A externí odměny?"}]){
   const a=buildPortfolioFollowupPreview(q,date,anchor,date,poison,c);
   assert.equal(a.status,"blocked",JSON.stringify(a));
   assert.equal(a.result,null);
  }
 }
 assert.equal(reads,0);
});
test("partial evidence cannot substitute an available total for unavailable profit or comparison",()=>{
 const partial=fixtures.get("P09");
 for(const q of ["A investiční zisk?","A jednoduchá výnosnost?","A relativní rozdíl hodnoty portfolia vůči čistým vkladům?"]){
  const a=buildPortfolioFollowupPreview(q,date,anchor,date,{portfolio:partial},declaration(q));
  assert.ok(["blocked","no-values"].includes(a.status),JSON.stringify(a));
  assert.equal(a.result?.returnedValueCount??0,0);
  assert.equal(a.result?.relativeDifferencePct??null,null);
 }
 for(const reports of [{},Object.create({portfolio:report})]){
  const q="A čisté vklady?";
  const a=buildPortfolioFollowupPreview(q,date,anchor,date,reports,declaration(q));
  assert.equal(a.status,"blocked");
  assert.equal(a.result,null);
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
