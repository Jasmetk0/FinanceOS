import test from "node:test";
import assert from "node:assert/strict";
import {RETIREMENT_RISK_DEFAULTS,runRetirementMonteCarlo,compareWithdrawalStrategies} from "../lib/simulator/risk.ts";
const input=(overrides={})=>({...RETIREMENT_RISK_DEFAULTS,years:2,retirementAfterYears:0,trials:100,initialCzk:12000,monthlyContributionCzk:0,expectedAnnualReturnPct:0,annualVolatilityPct:0,annualInflationPct:0,annualContributionIncreasePct:0,retirementIncomeMonthlyRealCzk:1000,...overrides});
const config={annualBalanceRatePct:12,floorRealCzk:500,ceilingRealCzk:1000};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,JSON.stringify({a,b}));
test("lower withdrawals do not become successful simply because the portfolio survives",()=>{
 const [fixed,percentage,bounded]=compareWithdrawalStrategies(input(),config).strategies;
 near(fixed.medianMonthlyRealCzk,500);assert.equal(fixed.everEmptyPct,100);assert.equal(fixed.fullTargetPct,0);assert.equal(fixed.targetMonthsPct,50);
 assert.equal(percentage.everEmptyPct,0);assert.equal(percentage.fullTargetPct,0);assert.equal(percentage.fullFloorPct,0);
 near(percentage.medianFinalRealCzk,12000*.99**24);
 near(bounded.medianMonthlyRealCzk,500);assert.equal(bounded.fullFloorPct,100);assert.equal(bounded.fullTargetPct,0);assert.equal(bounded.everEmptyPct,100);
});
test("fixed strategy agrees with existing Monte Carlo for identical seed, target and inflation",()=>{
 const i=input({years:7,retirementAfterYears:3,initialCzk:50000,monthlyContributionCzk:1000,expectedAnnualReturnPct:8,annualVolatilityPct:25,annualInflationPct:3,annualContributionIncreasePct:2,seed:123});
 const d=compareWithdrawalStrategies(i,config),r=runRetirementMonteCarlo(i),fixed=d.strategies[0];
 near(fixed.fullTargetPct,r.incomeFundedPct);near(fixed.medianFinalRealCzk,r.medianFinalRealCzk);near(fixed.p10FinalRealCzk,r.p10FinalRealCzk);
 near(fixed.p90TargetGapRealCzk,r.p90RealShortfallCzk);
 assert.deepEqual(d,compareWithdrawalStrategies(i,config));
});
test("bounded strategy with equal floor and ceiling equals fixed income when target matches",()=>{
 const i=input({annualInflationPct:5,expectedAnnualReturnPct:4,annualVolatilityPct:15});
 const [fixed,,bounded]=compareWithdrawalStrategies(i,{...config,floorRealCzk:1000,ceilingRealCzk:1000}).strategies;
 const {id:a,...f}=fixed,{id:b,...g}=bounded;assert.deepEqual(f,g);
});
test("zero rate, zero target and empty capital do not create income",()=>{
 const r=compareWithdrawalStrategies(input({initialCzk:0,retirementIncomeMonthlyRealCzk:0}),{annualBalanceRatePct:0,floorRealCzk:0,ceilingRealCzk:0});
 for(const s of r.strategies){assert.equal(s.fullTargetPct,100);assert.equal(s.medianMonthlyRealCzk,0);assert.equal(s.everEmptyPct,100);}
});
test("reject invalid bounds and rates, year labels and withdrawal months are exact",()=>{
 const i=input({years:3,retirementAfterYears:2,currentAge:40});
 const r=compareWithdrawalStrategies(i,config);assert.equal(r.withdrawalMonths,12);assert.equal(r.strategies[0].years[0].age,43);
 assert.throws(()=>compareWithdrawalStrategies(i,{...config,annualBalanceRatePct:101}));
 assert.throws(()=>compareWithdrawalStrategies(i,{...config,floorRealCzk:2000}));
 assert.throws(()=>compareWithdrawalStrategies(i,{...config,ceilingRealCzk:NaN}));
});
