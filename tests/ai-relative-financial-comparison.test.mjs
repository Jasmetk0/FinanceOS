import test from "node:test";
import assert from "node:assert/strict";
import {buildRelativeFinancialComparisonPreview} from "../lib/shared/ai-financial-comparison.ts";
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {runStructuredStress} from "../scripts/benchmark-ai-structured-stress.mjs";
const date="2026-12-05";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c]));
const budgetQuestion="Jaký je relativní rozdíl celkových příjmů vůči čistým výdajům za poslední 3 uzavřené měsíce?";
const portfolioQuestion="Jaký je relativní rozdíl hodnoty portfolia vůči čistým vkladům?";
const preview=(q,r)=>buildRelativeFinancialComparisonPreview(q,date,r);
test("relative differences use explicitly ordered positive baselines",()=>{
 for(const [q,source,expected,relation,ids] of [
  [budgetQuestion,"B01","44.16","first-greater",["budget-gross","budget-expenses"]],
  ["Jaký je relativní rozdíl čistých výdajů vůči celkovým příjmům za poslední 3 uzavřené měsíce?","B01","-30.63","second-greater",["budget-expenses","budget-gross"]],
  [portfolioQuestion,"P01","26.00","first-greater",["portfolio-value","portfolio-net"]],
  ["Jaký je relativní rozdíl čistých vkladů vůči hodnotě portfolia?","P01","-20.63","second-greater",["portfolio-net","portfolio-value"]]
 ]){
  const r=preview(q,fixtures.get(source).report);
  assert.equal(r.status,"value-review",JSON.stringify(r));
  assert.equal(r.relativeDifferencePct,expected,q);
  assert.equal(r.relation,relation);
  assert.deepEqual(r.metric.sourceMetricIds,ids);
  assert.equal(r.metric.baselineMetricId,ids[1]);
  assert.equal(r.metric.unit,"percent");
  assert.deepEqual(r.months,source==="B01"?["2026-09","2026-10","2026-11"]:[]);
  for(const key of ["executionAuthorized","modelUsed","financialDataFetched","completeCoverageVerified","sourceAuthenticityVerified","semanticVerified"])assert.equal(r[key],false,key);
  assert.equal(r.requiresUserConfirmation,true);
 }
});
const single="Jaký je relativní rozdíl celkových příjmů vůči čistým výdajům od 2026-11 do 2026-11?";
const report=(incomeCzk,expensesCzk)=>buildBudgetAnalysis([{month:"2026-11",incomeCzk,expensesCzk,giftsCzk:0,interestCzk:0,cashbackCzk:0,netCzk:incomeCzk-expensesCzk}],"2026-12");
test("integer arithmetic handles equality, zero numerator, negative differences and rounding ties",()=>{
 for(const [a,b,expected,relation] of [[100,100,"0.00","equal"],[0,100,"-100.00","second-greater"],[400.01,200,"100.01","first-greater"],[199.99,200,"-0.01","second-greater"],[199.99,300,"-33.34","second-greater"],[999.99,1000,"0.00","second-greater"]]){
  const r=preview(single,report(a,b));
  assert.equal(r.status,"value-review",JSON.stringify(r));
  assert.equal(r.relativeDifferencePct,expected);
  assert.equal(r.relation,relation);
 }
});
test("nonpositive denominators, negative operands and excessive results are withheld",()=>{
 for(const [a,b] of [[0,0],[100,0],[100,-1],[-1,100],[90000000000000,0.01]]){
  const r=preview(single,report(a,b));
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.relativeDifferencePct,null);
  assert.equal(r.relation,null);
 }
});
test("ambiguous baseline, cross-scope and unsupported requests do not inspect reports",()=>{
 const poison=()=>{throw Error("must not inspect");};
 for(const q of ["Jaký je relativní rozdíl mezi hodnotou portfolia a čistými vklady?","Jaký je relativní rozdíl hodnoty portfolia vůči čistým vkladům včera?","Jaký je relativní rozdíl celkových příjmů vůči čistým výdajům?","Jaký je relativní rozdíl hodnoty portfolia vůči potřebnému kapitálu?","Jaký je relativní rozdíl hodnoty portfolia vůči čistým vkladům v EUR?","Jaký je relativní rozdíl hodnoty portfolia vůči čistým vkladům a pak prodej?"]){
  const r=preview(q,poison);
  assert.equal(r.status,"clarify",q);
  assert.equal(r.relativeDifferencePct,null);
 }
});
test("gapped, incomplete, stale or incompatible evidence is not used",()=>{
 for(const id of ["B08","B10","B11","B13"]){
  const r=preview(budgetQuestion,fixtures.get(id).report);
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.relativeDifferencePct,null);
 }
 for(const source of [null,fixtures.get("P09").report]){
  const r=preview(portfolioQuestion,source);
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.relativeDifferencePct,null);
 }
 assert.throws(()=>preview(portfolioQuestion,fixtures.get("B01").report),/Invalid local analysis/);
});
test("frozen structured benchmarks remain exact",()=>{
 const r=runStructuredStress();
 assert.equal(r.fixtureSha256,"211371996bfcbfd46f59f0fe28b66ada7b77aaa4e8346c5157a2b877506f6101");
 assert.equal(r.prior.original.total.passed,68);
 assert.equal(r.prior.challenge.total.passed,40);
 assert.equal(r.total.passed,48);
 assert.equal(r.total.critical+r.prior.original.total.critical+r.prior.challenge.total.critical,0);
});
