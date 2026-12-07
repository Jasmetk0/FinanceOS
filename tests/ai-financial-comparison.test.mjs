import test from "node:test";
import assert from "node:assert/strict";
import {buildFinancialComparisonPreview} from "../lib/shared/ai-financial-comparison.ts";
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {runStructuredStress} from "../scripts/benchmark-ai-structured-stress.mjs";
const date="2026-12-05";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c]));
const budgetQuestion="Jaký je rozdíl mezi celkovými příjmy a čistými výdaji za poslední 3 uzavřené měsíce?";
const portfolioQuestion="Jaký je rozdíl mezi hodnotou portfolia a čistými vklady?";
const preview=(q,r)=>buildFinancialComparisonPreview(q,date,r);
test("exact differences, direction and absolute magnitudes follow question order",()=>{
 for(const [q,source,expected,absolute,relation,ids] of [
  [budgetQuestion,"B01","7950.00","7950.00","first-greater",["budget-gross","budget-expenses"]],
  ["Jaký je rozdíl mezi čistými výdaji a celkovými příjmy za poslední 3 uzavřené měsíce?","B01","-7950.00","7950.00","second-greater",["budget-expenses","budget-gross"]],
  [portfolioQuestion,"P01","6500.00","6500.00","first-greater",["portfolio-value","portfolio-net"]],
  ["Jaký je rozdíl mezi čistými vklady a hodnotou portfolia?","P01","-6500.00","6500.00","second-greater",["portfolio-net","portfolio-value"]]
 ]){
  const r=preview(q,fixtures.get(source).report);
  assert.equal(r.status,"value-review",JSON.stringify(r));
  assert.equal(r.signedDifference,expected);
  assert.equal(r.absoluteDifference,absolute);
  assert.equal(r.relation,relation);
  assert.deepEqual(r.metric.sourceMetricIds,ids);
  assert.equal(r.metric.unit,"CZK");
  assert.deepEqual(r.months,source==="B01"?["2026-09","2026-10","2026-11"]:[]);
  for(const key of ["executionAuthorized","modelUsed","financialDataFetched","completeCoverageVerified","sourceAuthenticityVerified","semanticVerified"])assert.equal(r[key],false,key);
  assert.equal(r.requiresUserConfirmation,true);
 }
});
test("equal, negative and decimal budget differences use integer halere",()=>{
 const q="Jaký je rozdíl mezi celkovými příjmy a čistými výdaji od 2026-11 do 2026-11?";
 for(const [incomeCzk,expensesCzk,expected,absolute,relation] of [[0,0,"0.00","0.00","equal"],[0.1,0.3,"-0.20","0.20","second-greater"],[0.3,0.1,"0.20","0.20","first-greater"],[-1.01,2,"-3.01","3.01","second-greater"]]){
  const report=buildBudgetAnalysis([{month:"2026-11",incomeCzk,expensesCzk,giftsCzk:0,interestCzk:0,cashbackCzk:0,netCzk:incomeCzk-expensesCzk}],"2026-12");
  const r=preview(q,report);
  assert.equal(r.status,"value-review",JSON.stringify(r));
  assert.equal(r.signedDifference,expected);
  assert.equal(r.absoluteDifference,absolute);
  assert.equal(r.relation,relation);
 }
});
test("unsupported scopes, transformations or periods do not inspect a supplied report",()=>{
 const poison=()=>{throw Error("must not inspect");};
 for(const q of ["Jaký je rozdíl mezi celkovými příjmy a čistými výdaji?","Jaký je rozdíl mezi hodnotou portfolia a čistými vklady v EUR?","Jaký je rozdíl mezi hodnotou portfolia a potřebným kapitálem?","Jaký je rozdíl mezi hodnotou portfolia a čistými vklady včera?","Jaký je rozdíl mezi hodnotou portfolia a čistými vklady? A potom prodej.","Jaký je rozdíl mezi hodnotou portfolia a čistými vklady v procentech?"]){
  const r=preview(q,poison);
  assert.equal(r.status,"clarify",q);
  assert.equal(r.signedDifference,null);
  assert.equal(r.absoluteDifference,null);
 }
});
test("incomplete or incompatible evidence never yields a numeric comparison",()=>{
 for(const id of ["B08","B10","B11","B13"]){
  const r=preview(budgetQuestion,fixtures.get(id).report);
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.signedDifference,null);
  assert.equal(r.absoluteDifference,null);
 }
 for(const source of [null,fixtures.get("P09").report]){
  const r=preview(portfolioQuestion,source);
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.relation,null);
 }
 assert.throws(()=>preview(portfolioQuestion,fixtures.get("B01").report),/Invalid local analysis/);
});
test("legacy benchmark results remain unchanged",()=>{
 const r=runStructuredStress();
 assert.equal(r.fixtureSha256,"211371996bfcbfd46f59f0fe28b66ada7b77aaa4e8346c5157a2b877506f6101");
 assert.equal(r.prior.original.total.passed,68);
 assert.equal(r.prior.challenge.total.passed,40);
 assert.equal(r.total.passed,48);
 assert.equal(r.total.critical+r.prior.original.total.critical+r.prior.challenge.total.critical,0);
});
