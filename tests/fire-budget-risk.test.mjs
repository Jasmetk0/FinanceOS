import test from "node:test";
import assert from "node:assert/strict";
import {RETIREMENT_RISK_DEFAULTS,runRetirementMonteCarlo,runRetirementMonteCarloWithContributions} from "../lib/simulator/risk.ts";
import {dispatchRiskJob} from "../lib/simulator/risk-jobs.ts";
const input={...RETIREMENT_RISK_DEFAULTS,years:8,retirementAfterYears:4,trials:100,initialCzk:10000,monthlyContributionCzk:1000,annualContributionIncreasePct:0,retirementIncomeMonthlyRealCzk:500,goalWithdrawalRatePct:5,seed:123};
test("empty or equivalent scheduled contributions preserve all original seeded results",()=>{
 const original=runRetirementMonteCarlo(input);
 assert.deepEqual(runRetirementMonteCarloWithContributions(input,[]),original);
 assert.deepEqual(runRetirementMonteCarloWithContributions(input,Array(24).fill(1000)),original);
});
test("same seed makes larger contributions weakly improve capital and funding under identical market paths",()=>{
 const before=JSON.stringify(input),low=Array(36).fill(300),high=Array(36).fill(1500);
 const a=runRetirementMonteCarloWithContributions(input,low),b=runRetirementMonteCarloWithContributions(input,high);
 assert.equal(a.medianMarketMaxDrawdownPct,b.medianMarketMaxDrawdownPct);
 for(const [i,p] of a.points.entries()){
   assert.ok(p.medianRealCzk<=b.points[i].medianRealCzk);
   assert.ok(p.p10RealCzk<=b.points[i].p10RealCzk);
   assert.ok(p.p90RealCzk<=b.points[i].p90RealCzk);
 }
 for(const k of ["retirementGoalHitPct","incomeFundedPct","jointSuccessPct"])assert.ok(a[k]<=b[k]);
 assert.deepEqual(dispatchRiskJob({kind:"scheduledMonteCarlo",args:[input,high]}),{ok:true,result:b});
 assert.equal(JSON.stringify(input),before);
});
test("malformed or post-retirement replacements are rejected",()=>{
 for(const bad of [[NaN],[-1],[Infinity],[,100],["100"],Array(49).fill(0),Array(61).fill(1),null]){
   assert.throws(()=>runRetirementMonteCarloWithContributions(input,bad),/náhradních příspěvků/);
 }
 assert.equal(dispatchRiskJob({kind:"scheduledMonteCarlo",args:[input,[-1]]}).ok,false);
});
