import test from "node:test";
import assert from "node:assert/strict";
import {RETIREMENT_RISK_DEFAULTS,runRetirementMonteCarlo,solveRiskContribution} from "../lib/simulator/risk.ts";
const input=(overrides={})=>({...RETIREMENT_RISK_DEFAULTS,years:2,retirementAfterYears:1,trials:100,initialCzk:0,expectedAnnualReturnPct:0,annualVolatilityPct:0,annualInflationPct:0,annualContributionIncreasePct:0,retirementIncomeMonthlyRealCzk:1000,goalWithdrawalRatePct:5,...overrides});
test("deterministic capital and funding criteria require different contributions",()=>{
 const a=solveRiskContribution(input(),90,"capital",30000);
 const b=solveRiskContribution(input(),90,"funding",30000);
 const c=solveRiskContribution(input(),90,"joint",30000);
 assert.equal(a.monthlyCzk,20000);assert.equal(b.monthlyCzk,1000);assert.equal(c.monthlyCzk,20000);
 assert.equal(c.successPct,100);assert.equal(c.previousPct,0);
});
test("zero contribution and impossible immediate retirement are explicit",()=>{
 const a=solveRiskContribution(input({initialCzk:250000,retirementAfterYears:0}),100,"joint",10000);
 assert.equal(a.monthlyCzk,0);assert.equal(a.previousPct,null);
 const b=solveRiskContribution(input({retirementAfterYears:0}),90,"joint",10000);
 assert.equal(b.monthlyCzk,null);assert.equal(b.successAtCapPct,0);
});
test("bounded search matches direct Monte Carlo on the same seed including predecessor",()=>{
 const i=input({years:8,retirementAfterYears:4,expectedAnnualReturnPct:8,annualVolatilityPct:25,annualInflationPct:3,annualContributionIncreasePct:2,initialCzk:5000,seed:123});
 for(const criterion of ["capital","funding","joint"]){
   const r=solveRiskContribution(i,87.5,criterion,100000);
   assert.ok(r.monthlyCzk!==null);assert.equal(r.requiredTrials,88);
   const get=v=>criterion==="capital"?v.retirementGoalHitPct:criterion==="funding"?v.incomeFundedPct:v.jointSuccessPct;
   const exact=get(runRetirementMonteCarlo({...i,monthlyContributionCzk:r.monthlyCzk}));
   assert.ok(Math.abs(exact-r.successPct)<1e-9);
   if(r.monthlyCzk>0){const prev=get(runRetirementMonteCarlo({...i,monthlyContributionCzk:r.monthlyCzk-100}));assert.ok(prev<87.5);assert.ok(Math.abs(prev-r.previousPct)<1e-9);}
 }
});
test("unattainable cap returns measured success at cap, repeatable and validated",()=>{
 const i=input({annualVolatilityPct:20});
 const r=solveRiskContribution(i,100,"joint",100);
 assert.equal(r.monthlyCzk,null);
 assert.ok(Math.abs(r.successAtCapPct-runRetirementMonteCarlo({...i,monthlyContributionCzk:100}).jointSuccessPct)<1e-9);
 assert.deepEqual(r,solveRiskContribution(i,100,"joint",100));
 assert.throws(()=>solveRiskContribution(i,0,"joint",100));
 assert.throws(()=>solveRiskContribution(i,90,"joint",101));
 assert.throws(()=>solveRiskContribution(i,90,"invalid",100));
});
