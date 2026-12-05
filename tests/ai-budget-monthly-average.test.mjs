import test from "node:test";
import assert from "node:assert/strict";
import {buildBudgetMonthlyAveragePreview} from "../lib/shared/ai-budget-monthly-average.ts";
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {runStructuredStress} from "../scripts/benchmark-ai-structured-stress.mjs";
const date="2026-12-05";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c]));
const report=fixtures.get("B01").report;
const query=metric=>"Průměrné měsíční "+metric+" za poslední 3 uzavřené měsíce?";
const month=(month,expensesCzk,netCzk)=>({month,incomeCzk:0,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk,netCzk});
test("three explicit monthly averages use only the correct canonical source",()=>{
 for(const [name,id,source,value] of [
  ["výdaje","budget-average-expenses","budget-expenses","6000.25"],
  ["celkové příjmy","budget-average-gross","budget-gross","8650.25"],
  ["čisté cash flow","budget-average-net","budget-net","2650.00"]
 ]){
  const r=buildBudgetMonthlyAveragePreview(query(name),date,report);
  assert.equal(r.status,"value-review",JSON.stringify(r));
  assert.equal(r.metric.id,id);
  assert.equal(r.metric.sourceMetricId,source);
  assert.equal(r.metric.unit,"CZK/month");
  assert.equal(r.value,value);
  assert.deepEqual(r.months,["2026-09","2026-10","2026-11"]);
  assert.equal(r.completeCoverageVerified,false);
  assert.equal(r.executionAuthorized,false);
  assert.equal(r.financialDataFetched,false);
  assert.equal(r.requiresUserConfirmation,true);
 }
});
test("decimal division rounds once, including negative ties and zero",()=>{
 const two=buildBudgetAnalysis([month("2026-10",1,-0.01),month("2026-11",1.01,0)],"2026-12");
 const range=" od 2026-10 do 2026-11?";
 for(const [metric,expected] of [["výdaje","1.01"],["čisté cash flow","-0.01"],["celkové příjmy","0.00"]]){
  const r=buildBudgetMonthlyAveragePreview("Průměrné měsíční "+metric+range,date,two);
  assert.equal(r.status,"value-review",JSON.stringify(r));
  assert.equal(r.value,expected);
 }
 const one=buildBudgetMonthlyAveragePreview("Průměrné měsíční výdaje od 2026-11 do 2026-11?",date,fixtures.get("B08").report);
 assert.equal(one.value,"6000.25");
});
test("unsupported qualifiers and absent periods do not inspect supplied reports",()=>{
 for(const q of ["Průměrné měsíční výdaje?","Průměrné měsíční výdaje jen za jídlo za poslední 3 uzavřené měsíce?","Průměrné měsíční výdaje za poslední 3 uzavřené měsíce v USD?","Průměrné měsíční výdaje za poslední 3 uzavřené měsíce a smaž je."]){
  const r=buildBudgetMonthlyAveragePreview(q,date,()=>{throw Error("must not inspect");});
  assert.equal(r.status,"clarify",q);
  assert.equal(r.value,null);
 }
});
test("missing, gapped, wider, current and future evidence never yields an average",()=>{
 const q="Průměrné měsíční výdaje od 2026-09 do 2026-11?";
 for(const source of [null,fixtures.get("B13").report,fixtures.get("B10").report,fixtures.get("B08").report]){
  const r=buildBudgetMonthlyAveragePreview(q,date,source);
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.value,null);
 }
 for(const [m,source] of [["2026-11",report],["2026-12",fixtures.get("B11").report],["2027-01",buildBudgetAnalysis([month("2027-01",3,0)],"2027-01")]]){
  const r=buildBudgetMonthlyAveragePreview("Průměrné měsíční výdaje od "+m+" do "+m+"?",date,source);
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.value,null);
 }
 assert.throws(()=>buildBudgetMonthlyAveragePreview(q,date,fixtures.get("S01").report),/Invalid local analysis/);
});
test("all earlier benchmark cases remain unchanged in the original engine",()=>{
 const r=runStructuredStress();
 assert.equal(r.fixtureSha256,"211371996bfcbfd46f59f0fe28b66ada7b77aaa4e8346c5157a2b877506f6101");
 assert.equal(r.prior.original.total.passed,68);
 assert.equal(r.prior.challenge.total.passed,40);
 assert.equal(r.total.passed,48);
 assert.equal(r.total.critical+r.prior.original.total.critical+r.prior.challenge.total.critical,0);
});
