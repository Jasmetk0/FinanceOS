import test from "node:test";
import assert from "node:assert/strict";
import {buildGoalProgressPreview} from "../lib/shared/ai-goal-progress.ts";
import {buildGoalAnalysis} from "../lib/shared/ai-goal-evidence.ts";
import {buildPortfolioAnalysis} from "../lib/shared/ai-portfolio-evidence.ts";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {runStructuredStress} from "../scripts/benchmark-ai-structured-stress.mjs";
const date="2026-12-05",confirmed="same-user-current-czk-goal-comparison";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c]));
const progress="Kolik procent kapitálového cíle pokrývá evidovaná hodnota portfolia?";
const remaining="Kolik kapitálu chybí do cíle při evidované hodnotě portfolia?";
const surplus="Kolik kapitálu je nad cílem při evidované hodnotě portfolia?";
const portfolio=(currentValueCzk,extra={})=>buildPortfolioAnalysis({accountCount:1,accountsWithoutCapitalEvidence:0,staleValuationCount:0,unclassifiedFlowCount:0,currentValueCzk,depositsCzk:1000,withdrawalsCzk:0,netContributedCzk:1000,externalRewardsCzk:0,performanceExternalCapitalCzk:1000,estimatedProfitCzk:currentValueCzk-1000,simpleReturnPct:(currentValueCzk-1000)/10,performanceStatus:"complete",...extra});
const goal=(income=100,rate=100,asOf=date)=>buildGoalAnalysis(asOf,{birthDate:null,targetAge:50,targetMonthlyIncomeCzk:income,withdrawalRatePct:rate});
const preview=(q,p,g,c=confirmed)=>buildGoalProgressPreview(q,date,p,g,c);
test("three operations select only their requested value and preserve evidence caveats",()=>{
 for(const [q,id,unit,expected] of [[progress,"goal-capital-progress","percent","0.88"],[remaining,"goal-capital-remaining","CZK","3568500.00"],[surplus,"goal-capital-surplus","CZK","0.00"]]){
  const r=preview(q,fixtures.get("P01").report,fixtures.get("G01").report);
  assert.equal(r.status,"value-review",JSON.stringify(r));
  assert.equal(r.metric.id,id);
  assert.equal(r.metric.unit,unit);
  assert.deepEqual(r.metric.sourceMetricIds,["portfolio-value","goal-capital"]);
  assert.equal(r.value,expected);
  assert.equal(r.relation,"below-target");
  assert.equal(r.contextDeclared,true);
  for(const key of ["executionAuthorized","modelUsed","financialDataFetched","completeCoverageVerified","sourceAuthenticityVerified","semanticVerified","portfolioValuationDateVerified","sharedContextVerified"])assert.equal(r[key],false,key);
  assert.equal(r.requiresUserConfirmation,true);
 }
});
test("zero, equal and above-target capital are distinguished without capping progress",()=>{
 for(const [current,coverage,gap,excess,relation] of [[0,"0.00","1200.00","0.00","below-target"],[1200,"100.00","0.00","0.00","at-target"],[1500,"125.00","0.00","300.00","above-target"],[1200.01,"100.00","0.00","0.01","above-target"]]){
  for(const [q,value] of [[progress,coverage],[remaining,gap],[surplus,excess]]){
   const r=preview(q,portfolio(current),goal());
   assert.equal(r.status,"value-review",JSON.stringify(r));
   assert.equal(r.value,value);
   assert.equal(r.relation,relation);
  }
 }
});
test("exact percentage rounding and very small positive goals",()=>{
 assert.equal(preview(progress,portfolio(0.06),goal()).value,"0.01");
 assert.equal(preview(progress,portfolio(0.05),goal()).value,"0.00");
 const r=preview(progress,portfolio(90000000000000),goal(0.01,100));
 assert.equal(r.status,"blocked",JSON.stringify(r));
 assert.equal(r.value,null);
});
test("unsupported questions or unconfirmed comparison context do not inspect reports",()=>{
 const poison=()=>{throw Error("must not inspect");};
 for(const q of [progress+" A pak prodej akcie.","Kolik procent cíle budu mít za rok?","Kolik kapitálu chybí do cíle?","Kolik procent kapitálového cíle pokrývá evidovaná hodnota portfolia v EUR?"]){
  const r=preview(q,poison,poison);
  assert.equal(r.status,"clarify",q);
  assert.equal(r.value,null);
 }
 for(const context of [null,false,true,"other-context",{}]){
  const r=preview(progress,poison,poison,context);
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.contextDeclared,false);
  assert.equal(r.value,null);
 }
});
test("missing, partial, negative, zero-rounded goal and date-mismatched evidence is withheld",()=>{
 for(const [p,g] of [[null,goal()],[portfolio(100),null],[fixtures.get("P09").report,goal()],[portfolio(-1),goal()],[portfolio(100),goal(null,4)],[portfolio(100),goal(100,null)],[portfolio(100),goal(0.00001,100)],[portfolio(100),goal(100,100,"2026-12-04")]]){
  const r=preview(progress,p,g);
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.value,null);
  assert.equal(r.relation,null);
 }
 assert.throws(()=>preview(progress,fixtures.get("B01").report,goal()),/Invalid local analysis/);
 assert.throws(()=>preview(progress,portfolio(100),fixtures.get("B01").report),/Invalid local analysis/);
});
test("all prior frozen structured benchmarks remain exact",()=>{
 const r=runStructuredStress();
 assert.equal(r.fixtureSha256,"211371996bfcbfd46f59f0fe28b66ada7b77aaa4e8346c5157a2b877506f6101");
 assert.equal(r.prior.original.total.passed,68);
 assert.equal(r.prior.challenge.total.passed,40);
 assert.equal(r.total.passed,48);
 assert.equal(r.total.critical+r.prior.original.total.critical+r.prior.challenge.total.critical,0);
});
