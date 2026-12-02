import test from "node:test";
import assert from "node:assert/strict";
import {RETIREMENT_RISK_DEFAULTS,runRetirementMonteCarlo,runRetirementMonteCarloWithContributions} from "../lib/simulator/risk.ts";
import {fireBudgetChartData} from "../lib/simulator/fire-budget-chart.ts";
import {summarizeFireBudgetRisk} from "../lib/simulator/fire-budget-risk-summary.ts";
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

test("budget risk summary compares marginal quantiles and percentage points without mixing horizons",()=>{
 const baseline=runRetirementMonteCarlo(input);
 const planned=runRetirementMonteCarloWithContributions(input,Array(36).fill(1500));
 const funded=runRetirementMonteCarloWithContributions(input,Array(36).fill(300));
 const results=[baseline,planned,funded],before=JSON.stringify(results);
 const s=summarizeFireBudgetRisk(results,4);
 assert.equal(s.rows[1].p10Czk,planned.points[4].p10RealCzk);
 assert.equal(s.rows[2].p90Czk,funded.points[4].p90RealCzk);
 assert.equal(s.fundedVsPlanned.jointPp,funded.jointSuccessPct-planned.jointSuccessPct);
 assert.equal(s.fundedVsPlanned.medianCzk,funded.points[4].medianRealCzk-planned.points[4].medianRealCzk);
 assert.ok(s.fundedVsPlanned.medianCzk<=0);
 assert.ok(s.fundedVsPlanned.p90ShortfallCzk>=0);
 assert.equal(summarizeFireBudgetRisk([baseline,baseline,baseline],4).fundedVsPlanned.jointPp,0);
 assert.throws(()=>summarizeFireBudgetRisk(results,9),/horizontu/);
 assert.throws(()=>summarizeFireBudgetRisk([baseline,planned],4),/horizontu/);
 assert.throws(()=>summarizeFireBudgetRisk([baseline,planned,{...funded,trials:101}],4),/horizontu/);
 assert.equal(JSON.stringify(results),before);
});

test("age chart uses common scale, ordered percentile bands and exact selected year",()=>{
 const a=runRetirementMonteCarlo(input),b=runRetirementMonteCarloWithContributions(input,Array(36).fill(1500));
 const results=[a,b,a],chart=fireBudgetChartData(results,4);
 assert.equal(chart.years,8);
 assert.equal(chart.series[1].selected,b.points[4]);
 assert.equal(chart.series[0].points[0].x,64);
 assert.equal(chart.series[0].points[8].x,688);
 for(const s of chart.series)for(const p of s.points){
  assert.ok(p.highY<=p.medianY&&p.medianY<=p.lowY);
  assert.ok(p.highY>=24-1e-10&&p.lowY<=180);
 }
 assert.equal(fireBudgetChartData(results,9),null);
 assert.equal(fireBudgetChartData(results,-1),null);
 assert.equal(fireBudgetChartData([a,b],0),null);
 const invalid={...a,points:a.points.map((p,i)=>i===1?{...p,p90RealCzk:NaN}:p)};
 assert.equal(fireBudgetChartData([a,b,invalid],4),null);
});
