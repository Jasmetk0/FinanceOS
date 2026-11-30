import test from "node:test";
import assert from "node:assert/strict";
import {RETIREMENT_RISK_DEFAULTS,runRetirementMonteCarlo,solveRiskRetirementAge} from "../lib/simulator/risk.ts";
const input=(overrides={})=>({...RETIREMENT_RISK_DEFAULTS,years:5,retirementAfterYears:2,trials:100,currentAge:30,initialCzk:0,expectedAnnualReturnPct:0,annualVolatilityPct:0,annualInflationPct:0,annualContributionIncreasePct:0,monthlyContributionCzk:10000,retirementIncomeMonthlyRealCzk:1000,goalWithdrawalRatePct:5,...overrides});
test("deterministic capital and funding criteria find earliest different ages",()=>{
 const a=solveRiskRetirementAge(input(),90,"capital"),b=solveRiskRetirementAge(input(),90,"funding"),c=solveRiskRetirementAge(input(),90,"joint");
 assert.equal(a.first.age,32);assert.equal(b.first.age,31);assert.equal(c.first.age,32);
 assert.equal(c.terminalAge,35);assert.equal(c.rows.length,5);assert.equal(c.rows.at(-1).withdrawalYears,1);
});
test("every yearly result matches full seeded Monte Carlo with fixed end age",()=>{
 const i=input({years:8,initialCzk:25000,monthlyContributionCzk:3000,expectedAnnualReturnPct:8,annualVolatilityPct:25,annualInflationPct:3,annualContributionIncreasePct:2,seed:123});
 const r=solveRiskRetirementAge(i,87.5,"joint");assert.equal(r.requiredTrials,88);
 for(const p of r.rows){
   const a=runRetirementMonteCarlo({...i,retirementAfterYears:p.year});
   for(const [x,y] of [[p.capitalPct,a.retirementGoalHitPct],[p.fundingPct,a.incomeFundedPct],[p.jointPct,a.jointSuccessPct]])assert.ok(Math.abs(x-y)<1e-9,JSON.stringify({year:p.year,x,y}));
 }
 assert.deepEqual(r.first,r.rows.find(p=>p.qualifies)??null);
 assert.deepEqual(r,solveRiskRetirementAge(i,87.5,"joint"));
});
test("capital success can decrease with age; no monotonic assumption about capital",()=>{
 const r=solveRiskRetirementAge(input({initialCzk:300000,monthlyContributionCzk:0,expectedAnnualReturnPct:-30}),100,"capital");
 assert.equal(r.first.year,0);assert.equal(r.rows[0].capitalPct,100);assert.equal(r.rows.at(-1).capitalPct,0);
});
test("unattainable goal and immediate retirement with one-year horizon",()=>{
 const r=solveRiskRetirementAge(input({monthlyContributionCzk:0}),90,"joint");
 assert.equal(r.first,null);assert.equal(r.best.successPct,0);
 const a=solveRiskRetirementAge(input({years:1,retirementAfterYears:0,initialCzk:300000}),100,"joint");
 assert.equal(a.first.year,0);assert.equal(a.rows.length,1);
});
test("zero withdrawal and input validation",()=>{
 const i=input({retirementIncomeMonthlyRealCzk:0,monthlyContributionCzk:0});
 assert.equal(solveRiskRetirementAge(i,100,"joint").first.year,0);
 assert.throws(()=>solveRiskRetirementAge(i,0,"joint"));
 assert.throws(()=>solveRiskRetirementAge(i,101,"joint"));
 assert.throws(()=>solveRiskRetirementAge(i,90,"unknown"));
});
