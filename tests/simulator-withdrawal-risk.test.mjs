import test from "node:test";
import assert from "node:assert/strict";
import {RETIREMENT_RISK_DEFAULTS,runRetirementMonteCarlo,solveRiskWithdrawal} from "../lib/simulator/risk.ts";
const input=(overrides={})=>({...RETIREMENT_RISK_DEFAULTS,years:2,retirementAfterYears:0,trials:100,initialCzk:240000,monthlyContributionCzk:0,expectedAnnualReturnPct:0,annualVolatilityPct:0,annualInflationPct:0,annualContributionIncreasePct:0,goalWithdrawalRatePct:5,...overrides});
test("deterministic funding and FIRE capital are distinct limits",()=>{
 const a=solveRiskWithdrawal(input(),90,"capital",20000);
 const b=solveRiskWithdrawal(input(),90,"funding",20000);
 const c=solveRiskWithdrawal(input(),90,"joint",20000);
 assert.equal(a.monthlyRealCzk,1000);assert.equal(b.monthlyRealCzk,10000);assert.equal(c.monthlyRealCzk,1000);
 assert.equal(c.successPct,100);assert.equal(c.nextPct,0);assert.equal(c.capped,false);
});
test("cap attained is explicitly a lower bound and zero feasible income is distinct",()=>{
 const a=solveRiskWithdrawal(input(),100,"funding",5000);
 assert.equal(a.monthlyRealCzk,5000);assert.equal(a.capped,true);assert.equal(a.nextPct,null);
 const b=solveRiskWithdrawal(input({initialCzk:0}),90,"joint",5000);
 assert.equal(b.monthlyRealCzk,0);assert.equal(b.capped,false);assert.equal(b.nextPct,0);
});
test("same seeded sample agrees with full Monte Carlo at optimum and next step",()=>{
 const i=input({years:8,retirementAfterYears:4,monthlyContributionCzk:3000,expectedAnnualReturnPct:8,annualVolatilityPct:25,annualInflationPct:3,annualContributionIncreasePct:2,seed:123});
 for(const criterion of ["capital","funding","joint"]){
   const r=solveRiskWithdrawal(i,87.5,criterion,100000);
   assert.equal(r.requiredTrials,88);
   const get=v=>criterion==="capital"?v.retirementGoalHitPct:criterion==="funding"?v.incomeFundedPct:v.jointSuccessPct;
   const check=get(runRetirementMonteCarlo({...i,retirementIncomeMonthlyRealCzk:r.monthlyRealCzk}));
   assert.ok(Math.abs(check-r.successPct)<1e-9);assert.ok(check>=87.5);
   if(!r.capped){const next=get(runRetirementMonteCarlo({...i,retirementIncomeMonthlyRealCzk:r.monthlyRealCzk+100}));assert.ok(next<87.5);assert.ok(Math.abs(next-r.nextPct)<1e-9);}
 }
});
test("inflation reduces deterministic income capacity; repeatability and validation",()=>{
 const a=solveRiskWithdrawal(input(),90,"funding",20000),i=input({annualInflationPct:20});
 const b=solveRiskWithdrawal(i,90,"funding",20000);assert.ok(b.monthlyRealCzk<a.monthlyRealCzk);
 assert.deepEqual(b,solveRiskWithdrawal(i,90,"funding",20000));
 assert.throws(()=>solveRiskWithdrawal(i,0,"joint",100));
 assert.throws(()=>solveRiskWithdrawal(i,90,"joint",101));
 assert.throws(()=>solveRiskWithdrawal(i,90,"unknown",100));
});
