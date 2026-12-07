import test from "node:test";
import assert from "node:assert/strict";
import {parseFinancialComparisonLanguage} from "../lib/shared/ai-compositional-comparison-language.ts";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "../lib/shared/ai-unified-analysis.ts";
import {buildFinancialComparisonPreview,buildRelativeFinancialComparisonPreview} from "../lib/shared/ai-financial-comparison.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const date="2026-12-05";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const pairs=[
 {scope:"budget",source:"B01",a:{id:"budget-gross",nom:"celkové příjmy",ins:"celkovými příjmy",gen:"celkových příjmů",dat:"celkovým příjmům"},b:{id:"budget-expenses",nom:"čisté výdaje",ins:"čistými výdaji",gen:"čistých výdajů",dat:"čistým výdajům"},abs:["7950.00","-7950.00"],rel:["44.16","-30.63"],periods:[" za poslední 3 uzavřené měsíce"," za uplynulé 3 ukončené měsíce"," od 2026-09 do 2026-11"]},
 {scope:"portfolio",source:"P01",a:{id:"portfolio-value",nom:"hodnota portfolia",ins:"hodnotou portfolia",gen:"hodnoty portfolia",dat:"hodnotě portfolia"},b:{id:"portfolio-net",nom:"čisté vklady",ins:"čistými vklady",gen:"čistých vkladů",dat:"čistým vkladům"},abs:["6500.00","-6500.00"],rel:["26.00","-20.63"],periods:[""]}
];
const frames=[
 ["absolute-between","absolute",(a,b)=>"Jaký je rozdíl mezi "+a.ins+" a "+b.ins],
 ["absolute-czk-between","absolute",(a,b)=>"Jaký je korunový rozdíl mezi "+a.ins+" a "+b.ins],
 ["absolute-show","absolute",(a,b)=>"Uveď korunový rozdíl mezi "+a.ins+" a "+b.ins],
 ["relative-against","relative",(a,b)=>"Jaký je relativní rozdíl "+a.gen+" vůči "+b.dat],
 ["relative-percent-relation","relative",(a,b)=>"Jaký je procentní rozdíl "+a.gen+" ve vztahu k "+b.dat],
 ["relative-show","relative",(a,b)=>"Uveď relativní rozdíl "+a.gen+" vůči "+b.dat]
];
test("48 independent frame, ordered operand and period combinations preserve exact arithmetic",()=>{
 const questions=new Set();
 for(const pair of pairs)for(const reverse of [false,true])for(const [frameId,kind,frame] of frames)for(const period of pair.periods){
  const [a,b]=reverse?[pair.b,pair.a]:[pair.a,pair.b];
  const q=frame(a,b)+period+"?";
  questions.add(q);
  const parsed=parseFinancialComparisonLanguage(q);
  assert.ok(parsed,q);
  assert.equal(parsed.frameId,frameId,q);
  assert.equal(parsed.kind,kind);
  assert.equal(parsed.reverse,reverse);
  assert.equal(parsed.firstMetricId,a.id);
  assert.equal(parsed.secondMetricId,b.id);
  assert.equal(parsed.baselineMetricId,kind==="relative"?b.id:null);
  assert.equal(parsed.financialDataRead,false);
  assert.equal(parsed.semanticVerified,false);
  const plan=planUnifiedAnalysis(q,date);
  assert.equal(plan.status,"review",JSON.stringify(plan));
  assert.equal(plan.mode,"derived");
  assert.deepEqual(plan.requiredReports,[pair.scope]);
  const reads=[];
  const reports=new Proxy({[pair.scope]:fixtures.get(pair.source)},{get(target,key){reads.push(key);return target[key]},ownKeys(){throw Error("must not enumerate reports")}});
  const result=buildUnifiedAnalysisPreview(q,date,reports);
  assert.equal(result.status,"value-review",JSON.stringify(result));
  assert.deepEqual(result.result.metric.sourceMetricIds,[a.id,b.id]);
  assert.equal(result.result.relation,reverse?"second-greater":"first-greater");
  assert.equal(result.result.metric.unit,kind==="relative"?"percent":"CZK");
  if(kind==="relative"){
   assert.equal(result.result.relativeDifferencePct,pair.rel[Number(reverse)],q);
   assert.equal(result.result.metric.baselineMetricId,b.id);
  }else{
   assert.equal(result.result.signedDifference,pair.abs[Number(reverse)],q);
   assert.equal(result.result.absoluteDifference,pair.abs[0]);
  }
  assert.deepEqual(result.result.months,pair.scope==="budget"?["2026-09","2026-10","2026-11"]:[]);
  assert.deepEqual(reads,[pair.scope]);
  assert.equal(result.executionAuthorized,false);
 }
 assert.equal(questions.size,48);
});
test("directional frames preserve actual signed relation rather than assuming the question premise",()=>{
 for(const [q,kind,reverse] of [
  ["O kolik korun přesahují čisté výdaje celkové příjmy od 2026-09 do 2026-11?","absolute",true],
  ["O kolik Kč se liší celkové příjmy od čistých výdajů od 2026-09 do 2026-11?","absolute",false],
  ["O kolik procent jsou celkové příjmy nižší než čisté výdaje od 2026-09 do 2026-11?","relative",false],
  ["O kolik procent je evidovaná hodnota portfolia nižší než čisté vklady?","relative",false],
  ["Jaký korunový rozdíl mají čisté vklady oproti hodnotě portfolia?","absolute",true]
 ]){
  const p=parseFinancialComparisonLanguage(q);
  assert.ok(p,q);
  assert.equal(p.kind,kind);
  assert.equal(p.reverse,reverse);
  const r=buildUnifiedAnalysisPreview(q,date,{budget:fixtures.get("B01"),portfolio:fixtures.get("P01")});
  assert.equal(r.status,"value-review",JSON.stringify(r));
  assert.equal(r.result.relation,reverse?"second-greater":"first-greater");
 }
});
test("unknown, duplicate or cross-scope operands and ambiguous baselines cannot read reports",()=>{
 const poison=new Proxy({}, {get(){throw Error("unexpected report access")},getOwnPropertyDescriptor(){throw Error("unexpected report inspection")}});
 for(const q of [
  "Jaký je korunový rozdíl mezi hodnotou portfolia a hodnotou portfolia?",
  "Jaký je relativní rozdíl mezi hodnotou portfolia a čistými vklady?",
  "Jaký je relativní rozdíl hodnoty portfolia vůči potřebnému kapitálu?",
  "Uveď korunový rozdíl mezi celkovými příjmy a čistými výdaji?",
  "Jaký je relativní rozdíl čistých vkladů vůči hodnotě portfolia za minulý měsíc?",
  "Uveď relativní rozdíl hodnoty portfolia vůči čistým vkladům v USD?",
  "Uveď korunový rozdíl mezi celkovými příjmy a čistými výdaji jen za jídlo od 2026-09 do 2026-11?"
 ]){
  assert.equal(parseFinancialComparisonLanguage(q),null,q);
  const r=buildUnifiedAnalysisPreview(q,date,poison,poison);
  assert.equal(r.status,"clarify",JSON.stringify(r));
  assert.equal(r.result,null);
 }
 const q="Uveď relativní rozdíl celkových příjmů vůči čistým výdajům od 2026-15 do 2026-16?";
 assert.equal(buildUnifiedAnalysisPreview(q,date,poison,poison).status,"clarify");
});
test("new frames retain exact evidence and calculator kind gates",()=>{
 const q="Jaký je korunový rozdíl mezi celkovými příjmy a čistými výdaji za uplynulé 3 ukončené měsíce?";
 for(const source of ["B08","B10","B11","B13"]){
  const r=buildUnifiedAnalysisPreview(q,date,{budget:fixtures.get(source)});
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.result.signedDifference,null);
 }
 assert.equal(buildRelativeFinancialComparisonPreview(q,date,()=>{}).status,"clarify");
 assert.equal(buildFinancialComparisonPreview("Uveď relativní rozdíl hodnoty portfolia vůči čistým vkladům?",date,()=>{}).status,"clarify");
 const single=buildUnifiedAnalysisPreview("Uveď korunový rozdíl mezi celkovými příjmy a čistými výdaji za minulý měsíc?",date,{budget:fixtures.get("B08")});
 assert.equal(single.status,"value-review",JSON.stringify(single));
 assert.equal(single.result.signedDifference,"2650.00");
 assert.deepEqual(single.result.months,["2026-11"]);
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
