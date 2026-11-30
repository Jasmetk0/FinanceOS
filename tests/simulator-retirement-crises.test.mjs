import test from "node:test";
import assert from "node:assert/strict";
import {RETIREMENT_RISK_DEFAULTS,runRetirementMonteCarlo,crisisMultipliers,compareRetirementCrises,runRetirementCrisisArm,assembleRetirementCrises} from "../lib/simulator/risk.ts";
const input=(overrides={})=>({...RETIREMENT_RISK_DEFAULTS,years:2,retirementAfterYears:0,trials:100,initialCzk:24000,monthlyContributionCzk:0,expectedAnnualReturnPct:0,annualVolatilityPct:0,annualInflationPct:0,annualContributionIncreasePct:0,retirementIncomeMonthlyRealCzk:1000,...overrides});
const shock=(startMonth,durationMonths,lossPct)=>({startMonth,durationMonths,lossPct});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7*Math.max(1,Math.abs(b)),JSON.stringify({a,b}));
test("zero added shock reproduces the original seeded result exactly",()=>{
 const i=input({annualVolatilityPct:20,expectedAnnualReturnPct:8});
 const d=compareRetirementCrises(i,[shock(1,12,0)]);
 assert.deepEqual(d.baseline,runRetirementMonteCarlo(i));assert.deepEqual(d.stressed,d.baseline);
 assert.deepEqual(d.delta,{capitalPp:0,fundingPp:0,jointPp:0,medianFinalCzk:0,p90ShortfallCzk:0});
});
test("multi-month and repeated shocks compound exactly without invented recovery",()=>{
 const events=[shock(10,3,25),shock(1,6,40)];
 const d=compareRetirementCrises(input({retirementIncomeMonthlyRealCzk:0}),events);
 near(d.relativeMarketFactor,.45);near(d.stressed.medianFinalRealCzk,24000*.45);
 assert.equal(d.events[0].startMonth,1);assert.equal(events[0].startMonth,10);
 const f=crisisMultipliers(24,events).factors;near(Array.from(f).reduce((a,b)=>a*b,1),.45);assert.equal(f[7],1);
});
test("identical losses early and late lead to different funded outcomes with withdrawals",()=>{
 const early=compareRetirementCrises(input(),[shock(1,1,50)]);
 const late=compareRetirementCrises(input(),[shock(24,1,50)]);
 assert.equal(early.baseline.incomeFundedPct,100);assert.equal(early.stressed.incomeFundedPct,0);
 near(early.stressed.p90RealShortfallCzk,12000);near(late.stressed.p90RealShortfallCzk,500);
 assert.ok(early.stressed.p90RealShortfallCzk>late.stressed.p90RealShortfallCzk);
});
test("seeded stochastic stress is repeatable and cannot improve funding or capital on paired paths",()=>{
 const i=input({years:5,retirementAfterYears:2,annualVolatilityPct:25,expectedAnnualReturnPct:7,monthlyContributionCzk:3000});
 const e=[shock(24,3,40),shock(40,2,20)];
 const d=compareRetirementCrises(i,e);
 assert.deepEqual(d,compareRetirementCrises(i,e));
 assert.ok(d.delta.capitalPp<=0&&d.delta.fundingPp<=0&&d.delta.jointPp<=0&&d.delta.medianFinalCzk<=1e-7&&d.delta.p90ShortfallCzk>=-1e-7);
});
test("reject overlapping, invalid, excessive and out-of-horizon events",()=>{
 for(const events of [[shock(1,3,20),shock(3,1,20)],[shock(0,1,20)],[shock(24,2,20)],[shock(1,1,100)],[shock(1,1,-1)],[shock(1,1,NaN)],[shock(1,1.5,20)],Array.from({length:7},(_,i)=>shock(i+1,1,10))])assert.throws(()=>crisisMultipliers(24,events));
});

test("independent crisis arms preserve exact sequential result and unshocked baseline",()=>{
 const i=input({years:5,retirementAfterYears:2,annualVolatilityPct:25,expectedAnnualReturnPct:7,monthlyContributionCzk:3000});
 const events=[shock(40,2,20),shock(24,3,40)];
 const baseline=runRetirementCrisisArm(i,[]);
 const stressed=runRetirementCrisisArm(i,events);
 assert.deepEqual(baseline,runRetirementMonteCarlo(i));
 assert.deepEqual(assembleRetirementCrises(i,events,baseline,stressed),compareRetirementCrises(i,events));
 assert.throws(()=>assembleRetirementCrises(i,events,{...baseline,trials:99},stressed));
});
