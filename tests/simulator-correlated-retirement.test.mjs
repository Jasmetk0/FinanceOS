import test from "node:test";
import assert from "node:assert/strict";
import {RETIREMENT_RISK_DEFAULTS,runRetirementMonteCarlo,runCorrelatedRetirement,correlationFactor,validateCorrelatedPortfolio} from "../lib/simulator/risk.ts";
const input=(overrides={})=>({...RETIREMENT_RISK_DEFAULTS,years:4,retirementAfterYears:2,trials:100,initialCzk:10000,monthlyContributionCzk:1000,annualInflationPct:0,annualContributionIncreasePct:0,retirementIncomeMonthlyRealCzk:100,...overrides});
const asset=(id,weightPct,expectedAnnualReturnPct,annualVolatilityPct)=>({id,weightPct,expectedAnnualReturnPct,annualVolatilityPct});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7*Math.max(1,Math.abs(b)),JSON.stringify({a,b}));
test("one asset reproduces the original seeded Monte Carlo exactly",()=>{
 const i=input(),config={assets:[asset("ETF",100,i.expectedAnnualReturnPct,i.annualVolatilityPct)],correlation:[[1]]};
 assert.deepEqual(runCorrelatedRetirement(i,config),runRetirementMonteCarlo(i));
});
test("constant monthly weights compound weighted monthly gross returns, not weighted annual rates",()=>{
 const i=input({years:2,retirementAfterYears:0,monthlyContributionCzk:0,retirementIncomeMonthlyRealCzk:0});
 const config={assets:[asset("A",50,20,0),asset("B",50,0,0)],correlation:[[1,0],[0,1]]};
 const r=runCorrelatedRetirement(i,config),gross=(Math.pow(1.2,1/12)+1)/2;
 near(r.medianFinalRealCzk,i.initialCzk*gross**24);near(r.p10FinalRealCzk,r.p90FinalRealCzk);
});
test("singular perfect correlation is accepted and factor reconstructs matrix",()=>{
 for(const rho of [-1,0,.4,1]){
   const l=correlationFactor([[1,rho],[rho,1]]);
   near(l[1][0],rho);near(l[1][0]**2+l[1][1]**2,1);
 }
 assert.throws(()=>correlationFactor([[1,.9,.9],[.9,1,-.9],[.9,-.9,1]]));
 assert.throws(()=>correlationFactor([[1,.2],[.3,1]]));
 assert.throws(()=>correlationFactor([[0,0],[0,1]]));
});
test("correlations affect multiasset risk and seed is reproducible",()=>{
 const i=input({years:2,retirementAfterYears:0,retirementIncomeMonthlyRealCzk:0}),assets=[asset("A",50,8,25),asset("B",50,8,25)];
 const independent={assets,correlation:[[1,0],[0,1]]},same={assets,correlation:[[1,1],[1,1]]};
 const a=runCorrelatedRetirement(i,independent),b=runCorrelatedRetirement(i,same);
 assert.deepEqual(a,runCorrelatedRetirement(i,independent));
 assert.notDeepEqual(a.points,b.points);
 assert.ok(a.p90FinalRealCzk-a.p10FinalRealCzk<b.p90FinalRealCzk-b.p10FinalRealCzk);
});
test("invalid weights, identity, volatility or matrix dimension reject instead of normalize",()=>{
 const a=asset("A",100,5,20);
 for(const config of [{assets:[{...a,weightPct:90}],correlation:[[1]]},{assets:[a],correlation:[[1,0],[0,1]]},{assets:[{...a,annualVolatilityPct:-1}],correlation:[[1]]},{assets:[{...a,weightPct:50},{...a,weightPct:50}],correlation:[[1,0],[0,1]]}])assert.throws(()=>validateCorrelatedPortfolio(config));
});
