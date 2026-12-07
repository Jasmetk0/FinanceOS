import test from "node:test";
import assert from "node:assert/strict";
import {planDerivedOperation,buildDerivedOperationPreview} from "../lib/shared/ai-derived-dispatch.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {runStructuredStress} from "../scripts/benchmark-ai-structured-stress.mjs";
const date="2026-12-05",period=" za poslední 3 uzavřené měsíce?";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const reports={budget:fixtures.get("B01"),portfolio:fixtures.get("P01"),position:fixtures.get("S01"),goal:fixtures.get("G01")};
const confirmations={ticker:"VWCE",goalContext:"same-user-current-czk-goal-comparison"};
const cases=[
 ["Průměrné měsíční výdaje"+period,"budget-average-expenses","monthly-average",["budget"],"value","6000.25"],
 ["Průměrné měsíční celkové příjmy"+period,"budget-average-gross","monthly-average",["budget"],"value","8650.25"],
 ["Průměrné měsíční čisté cash flow"+period,"budget-average-net","monthly-average",["budget"],"value","2650.00"],
 ["Hodnota pozice VWCE na jeden kus?","position-value-per-unit","unit-value",["position"],"value","345.70"],
 ["Jaký je rozdíl mezi celkovými příjmy a čistými výdaji"+period,"budget-recorded-comparison","absolute-comparison",["budget"],"signedDifference","7950.00"],
 ["Jaký je rozdíl mezi hodnotou portfolia a čistými vklady?","portfolio-recorded-comparison","absolute-comparison",["portfolio"],"signedDifference","6500.00"],
 ["Jaký je relativní rozdíl celkových příjmů vůči čistým výdajům"+period,"budget-relative-comparison","relative-comparison",["budget"],"relativeDifferencePct","44.16"],
 ["Jaký je relativní rozdíl hodnoty portfolia vůči čistým vkladům?","portfolio-relative-comparison","relative-comparison",["portfolio"],"relativeDifferencePct","26.00"],
 ["Kolik procent kapitálového cíle pokrývá evidovaná hodnota portfolia?","goal-capital-progress","goal-progress",["portfolio","goal"],"value","0.88"],
 ["Kolik kapitálu chybí do cíle při evidované hodnotě portfolia?","goal-capital-remaining","goal-progress",["portfolio","goal"],"value","3568500.00"],
 ["Kolik kapitálu je nad cílem při evidované hodnotě portfolia?","goal-capital-surplus","goal-progress",["portfolio","goal"],"value","0.00"]
];
test("pure plans select all eleven operations and disclose only their report requirements",()=>{
 for(const [q,id,family,scopes] of cases){
  const p=planDerivedOperation(q,date);
  assert.equal(p.status,"review",JSON.stringify(p));
  assert.deepEqual(p.operation,{family,id});
  assert.deepEqual(p.requiredReports,scopes);
  assert.deepEqual(p.requiredConfirmations,family==="unit-value"?["ticker"]:family==="goal-progress"?["goalContext"]:[]);
  assert.equal(p.mentionedTicker,family==="unit-value"?"VWCE":null);
  if(scopes[0]==="budget")assert.deepEqual(p.period.range,{from:"2026-09",until:"2026-12"});
  else assert.equal(p.period,null);
  for(const key of ["financialDataRead","financialDataFetched","executionAuthorized","semanticVerified","modelUsed"])assert.equal(p[key],false,key);
 }
 assert.equal(new Set(cases.map(c=>c[1])).size,11);
});
test("dispatcher reads exactly the selected report slots once and returns the original calculator output",()=>{
 for(const [q,id,family,scopes,field,value] of cases){
  const reads=[];
  const selected=new Proxy(reports,{get(target,key){reads.push(key);assert.ok(scopes.includes(key),"unexpected report "+String(key));return target[key];},ownKeys(){throw Error("must not enumerate reports");}});
  const r=buildDerivedOperationPreview(q,date,selected,confirmations);
  assert.equal(r.status,"value-review",JSON.stringify(r));
  assert.equal(r.result.metric.id,id);
  assert.equal(r.result[field],value,q);
  assert.deepEqual(reads,scopes);
  assert.equal(r.executionAuthorized,false);
  assert.equal(r.result.executionAuthorized,false);
  assert.equal(r.financialDataFetched,false);
  assert.equal(r.requiresUserConfirmation,true);
 }
});
test("unrecognized, ambiguous, malformed-period and explicit action requests never access reports",()=>{
 const poison=new Proxy({}, {get(){throw Error("must not read");},getOwnPropertyDescriptor(){throw Error("must not inspect");}});
 for(const q of ["Hodnota portfolia?","Průměrné měsíční výdaje?","Průměrné měsíční výdaje od 2026-15 do 2026-16?","Jaký je rozdíl mezi hodnotou portfolia a potřebným kapitálem?",cases[0][0]+" "+cases[3][0]]){
  const r=buildDerivedOperationPreview(q,date,poison,poison);
  assert.equal(r.status,"clarify",q);
  assert.equal(r.result,null);
  assert.deepEqual(r.plan.requiredReports,[]);
 }
 const r=buildDerivedOperationPreview("Prodej VWCE a zobraz hodnotu pozice.",date,poison,poison);
 assert.equal(r.status,"unsupported");
 assert.equal(r.result,null);
});
test("ticker and cross-report context confirmations are mandatory before report access",()=>{
 const poison=new Proxy({}, {get(){throw Error("must not read");},getOwnPropertyDescriptor(){throw Error("must not inspect");}});
 for(const [q,c,reason] of [[cases[3][0],{},"ticker-unconfirmed"],[cases[3][0],{ticker:"IREN"},"ticker-conflict"],[cases[8][0],{},"comparison-context-unconfirmed"],[cases[8][0],{goalContext:true},"comparison-context-unconfirmed"]]){
  const r=buildDerivedOperationPreview(q,date,poison,c);
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.reason,reason);
  assert.equal(r.result,null);
 }
});
test("missing and partial evidence stays blocked; reports inherited from prototypes are ignored",()=>{
 for(const [q,sources,c] of [[cases[0][0],{},{}],[cases[0][0],Object.create({budget:reports.budget}),{}],[cases[8][0],{portfolio:reports.portfolio},confirmations]]){
  const r=buildDerivedOperationPreview(q,date,sources,c);
  assert.equal(r.status,"blocked");
  assert.equal(r.reason,"missing-report");
  assert.equal(r.result,null);
 }
 const r=buildDerivedOperationPreview(cases[6][0],date,{budget:fixtures.get("B08")});
 assert.equal(r.status,"blocked");
 assert.equal(r.result.relativeDifferencePct,null);
 assert.equal(r.result.executionAuthorized,false);
});
test("all legacy structured benchmark cases remain unchanged",()=>{
 const r=runStructuredStress();
 assert.equal(r.fixtureSha256,"211371996bfcbfd46f59f0fe28b66ada7b77aaa4e8346c5157a2b877506f6101");
 assert.equal(r.prior.original.total.passed,68);
 assert.equal(r.prior.challenge.total.passed,40);
 assert.equal(r.total.passed,48);
 assert.equal(r.total.critical+r.prior.original.total.critical+r.prior.challenge.total.critical,0);
});
