import test from "node:test";
import assert from "node:assert/strict";
import {interpretDerivedQuestion} from "../lib/shared/ai-derived-semantics.ts";
import {planDerivedOperation,buildDerivedOperationPreview} from "../lib/shared/ai-derived-dispatch.ts";
import {planUnifiedAnalysis} from "../lib/shared/ai-unified-analysis.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const date="2026-12-05",period=" od 2026-09 do 2026-11?",goalContext="same-user-current-czk-goal-comparison";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const reports={budget:fixtures.get("B01"),position:fixtures.get("S01"),portfolio:fixtures.get("P01"),goal:fixtures.get("G01")};
const cases=[
 ["Měsíční průměr čistých výdajů"+period,"budget-average-expenses","monthly-average","closed-month-average","CZK/month",["budget-expenses"],["total"],["budget"],[]],
 ["Měsíční průměr celkových příjmů"+period,"budget-average-gross","monthly-average","closed-month-average","CZK/month",["budget-gross"],["total"],["budget"],[]],
 ["Měsíční průměr čistého cash flow"+period,"budget-average-net","monthly-average","closed-month-average","CZK/month",["budget-net"],["total"],["budget"],[]],
 ["Uveď hodnotu pozice VWCE na jeden kus?","position-value-per-unit","unit-value","positive-quantity-ratio","CZK/unit",["position-value","position-quantity"],["numerator","denominator"],["position"],["ticker"]],
 ["Uveď korunový rozdíl mezi čistými výdaji a celkovými příjmy"+period,"budget-recorded-comparison","absolute-comparison","signed-difference","CZK",["budget-expenses","budget-gross"],["first","second"],["budget"],[]],
 ["Uveď korunový rozdíl mezi hodnotou portfolia a čistými vklady?","portfolio-recorded-comparison","absolute-comparison","signed-difference","CZK",["portfolio-value","portfolio-net"],["first","second"],["portfolio"],[]],
 ["Uveď relativní rozdíl celkových příjmů vůči čistým výdajům"+period,"budget-relative-comparison","relative-comparison","relative-difference","percent",["budget-gross","budget-expenses"],["first","denominator"],["budget"],[]],
 ["Uveď relativní rozdíl čistých vkladů vůči hodnotě portfolia?","portfolio-relative-comparison","relative-comparison","relative-difference","percent",["portfolio-net","portfolio-value"],["first","denominator"],["portfolio"],[]],
 ["Kolik procent kapitálového cíle pokrývá evidovaná hodnota portfolia?","goal-capital-progress","goal-progress","capital-coverage","percent",["portfolio-value","goal-capital"],["current","target"],["portfolio","goal"],["goalContext"]],
 ["Kolik kapitálu chybí do cíle při evidované hodnotě portfolia?","goal-capital-remaining","goal-progress","capital-gap","CZK",["portfolio-value","goal-capital"],["current","target"],["portfolio","goal"],["goalContext"]],
 ["Kolik kapitálu je nad cílem při evidované hodnotě portfolia?","goal-capital-surplus","goal-progress","capital-surplus","CZK",["portfolio-value","goal-capital"],["current","target"],["portfolio","goal"],["goalContext"]]
];
test("all eleven operations have typed value-free meanings and matching calculator contracts",()=>{
 for(const [q,id,family,formula,unit,ids,roles,scopes,confirmations] of cases){
  const semantic=interpretDerivedQuestion(q,date);
  assert.equal(semantic.status,"review",JSON.stringify(semantic));
  const m=semantic.meaning;
  assert.deepEqual(m.operation,{id,family,formula});
  assert.equal(m.resultUnit,unit);
  assert.deepEqual(m.operands.map(o=>o.metricId),ids);
  assert.deepEqual(m.operands.map(o=>o.role),roles);
  assert.deepEqual(m.operands.map(o=>o.unit),ids.map(id=>id==="position-quantity"?"quantity":"CZK"));
  assert.deepEqual(m.requiredReports,scopes);
  assert.deepEqual(m.requiredConfirmations,confirmations);
  assert.deepEqual(m.period,scopes[0]==="budget"?{kind:"explicit-month-range",range:{from:"2026-09",until:"2026-12"}}:{kind:"recorded-snapshot",range:null});
  assert.deepEqual(m.identity,{mentionedTicker:family==="unit-value"?"VWCE":null,confirmed:false});
  assert.deepEqual(JSON.parse(JSON.stringify(semantic)),semantic);
  for(const key of ["financialDataRead","financialDataFetched","semanticVerified","executionAuthorized","modelUsed"])assert.equal(semantic[key],false,key);
  const p=planDerivedOperation(q,date);
  assert.deepEqual(p.semantic,semantic);
  assert.deepEqual(p.operation,{family,id});
  assert.deepEqual(p.requiredReports,scopes);
  assert.deepEqual(planUnifiedAnalysis(q,date).derived.semantic,semantic);
  const read=[];
  const selected=new Proxy(reports,{get(target,key){read.push(key);return target[key]},ownKeys(){throw Error("do not enumerate")}});
  const result=buildDerivedOperationPreview(q,date,selected,{ticker:"VWCE",goalContext});
  assert.equal(result.status,"value-review",JSON.stringify(result));
  assert.equal(result.result.metric.id,id);
  assert.equal(result.result.metric.unit,unit);
  assert.deepEqual(result.result.metric.sourceMetricIds??[result.result.metric.sourceMetricId],ids);
  assert.deepEqual(read,scopes);
 }
 assert.equal(new Set(cases.map(c=>c[1])).size,11);
});
test("paraphrases share meaning while preserving separate lexical provenance",()=>{
 for(const [a,b] of [
  ["Měsíční průměr čistých výdajů za uplynulé 3 ukončené měsíce?","Uveď průměrné měsíční výdaje"+period],
  ["Hodnota pozice VWCE na jeden kus?","Jaká hodnota pozice vwce připadá na jednu akcii?"],
  ["Jaký je relativní rozdíl hodnoty portfolia vůči čistým vkladům?","Uveď relativní rozdíl hodnoty portfolia vůči čistým vkladům?"],
  ["Kolik procent potřebného kapitálu pokrývá evidovaná hodnota portfolia?","Jakou procentní část cílového kapitálu představuje evidovaná hodnota investičního portfolia?"]
 ]){
  const x=interpretDerivedQuestion(a,date),y=interpretDerivedQuestion(b,date);
  assert.equal(x.status,"review",a);
  assert.equal(y.status,"review",b);
  assert.deepEqual(x.meaning,y.meaning);
  assert.notDeepEqual(x.language,y.language);
 }
});
test("meaning preserves operand order, period range and distinct operation formulas",()=>{
 const a=interpretDerivedQuestion("Uveď relativní rozdíl hodnoty portfolia vůči čistým vkladům?",date).meaning;
 const b=interpretDerivedQuestion("Uveď relativní rozdíl čistých vkladů vůči hodnotě portfolia?",date).meaning;
 assert.equal(a.operation.id,b.operation.id);
 assert.notDeepEqual(a,b);
 assert.equal(a.operands[1].metricId,"portfolio-net");
 assert.equal(b.operands[1].metricId,"portfolio-value");
 const c=interpretDerivedQuestion("Měsíční průměr výdajů za minulý měsíc?",date).meaning;
 const d=interpretDerivedQuestion("Měsíční průměr výdajů"+period,date).meaning;
 assert.notDeepEqual(c.period,d.period);
 assert.deepEqual(c.period.range,{from:"2026-11",until:"2026-12"});
});
test("meaning is regenerated and does not accept a caller supplied executable plan",()=>{
 const q=cases[0][0];
 const a=interpretDerivedQuestion(q,date);
 a.meaning.operands[0].metricId="goal-capital";
 a.meaning.requiredReports.push("goal");
 a.meaning.identity.confirmed=true;
 const b=interpretDerivedQuestion(q,date);
 assert.equal(b.meaning.operands[0].metricId,"budget-expenses");
 assert.deepEqual(b.meaning.requiredReports,["budget"]);
 assert.equal(b.meaning.identity.confirmed,false);
 assert.equal(planDerivedOperation(q,date).semantic.meaning.operands[0].metricId,"budget-expenses");
});
test("unresolved meaning is empty and confirmations remain independent of interpretation",()=>{
 const poison=new Proxy({}, {get(){throw Error("unexpected report access")},getOwnPropertyDescriptor(){throw Error("unexpected report inspection")}});
 for(const [q,status,reason] of [
  ["Hodnota portfolia?","clarify","unrecognized-operation"],
  ["Měsíční průměr výdajů od 2026-15 do 2026-16?","clarify","unresolved-period"],
  ["Jaký je relativní rozdíl mezi hodnotou portfolia a čistými vklady?","clarify","unrecognized-operation"],
  ["Prodej VWCE.","unsupported","explicit-action"]
 ]){
  const a=interpretDerivedQuestion(q,date);
  assert.equal(a.status,status);
  assert.equal(a.reason,reason);
  assert.equal(a.meaning,null);
  assert.equal(a.language,null);
  const r=buildDerivedOperationPreview(q,date,poison,poison);
  assert.equal(r.status,status);
  assert.equal(r.result,null);
 }
 for(const [q,c,reason] of [[cases[3][0],{},"ticker-unconfirmed"],[cases[3][0],{ticker:"IREN"},"ticker-conflict"],[cases[8][0],{},"comparison-context-unconfirmed"]]){
  const r=buildDerivedOperationPreview(q,date,poison,c);
  assert.equal(r.status,"blocked");
  assert.equal(r.reason,reason);
  assert.equal(r.plan.semantic.status,"review");
  assert.equal(r.plan.semantic.meaning.identity.confirmed,false);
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
