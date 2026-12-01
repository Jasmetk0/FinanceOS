import test from "node:test";
import assert from "node:assert/strict";
import {projectFireBudgetImpact} from "../lib/simulator/fire-budget-impact.ts";
import {RETIREMENT_RISK_DEFAULTS,runRetirementMonteCarlo} from "../lib/simulator/risk.ts";

const base={...RETIREMENT_RISK_DEFAULTS,initialCzk:10000,monthlyContributionCzk:1000,annualContributionIncreasePct:10,expectedAnnualReturnPct:0,annualInflationPct:0,annualVolatilityPct:0,retirementAfterYears:2,years:3,trials:100};
const schedule=Array.from({length:12},(_,i)=>({month:"2027-"+String(i+1).padStart(2,"0"),dcaPlannedCzk:1500,dcaFundedCzk:800}));
test("first-year DCA replaces FIRE contributions and all paths resume the same original schedule",()=>{
 const before=JSON.stringify({base,schedule});
 const r=projectFireBudgetImpact(base,schedule);
 assert.equal(r.points.length,3);
 assert.deepEqual(r.points[1],{year:1,age:base.currentAge+1,baselineRealCzk:22000,plannedRealCzk:28000,fundedRealCzk:19600});
 assert.ok(Math.abs(r.final.baselineRealCzk-35200)<1e-8);
 assert.ok(Math.abs(r.final.plannedRealCzk-41200)<1e-8);
 assert.ok(Math.abs(r.final.fundedRealCzk-32800)<1e-8);
 assert.ok(Math.abs(r.budgetImpactRealCzk-8400)<1e-8);
 assert.equal(r.scheduledDcaShortfallCzk,8400);
 assert.equal(JSON.stringify({base,schedule}),before);
});
test("constant-return FIRE baseline agrees with zero-volatility retirement model",()=>{
 const input={...base,expectedAnnualReturnPct:7,annualInflationPct:3,annualContributionIncreasePct:2,retirementAfterYears:5,years:6};
 const r=projectFireBudgetImpact(input,schedule);
 const simulation=runRetirementMonteCarlo(input);
 for(const point of r.points){
  assert.ok(Math.abs(point.baselineRealCzk-simulation.points[point.year].medianRealCzk)<1e-6);
  assert.ok(point.fundedRealCzk<=point.plannedRealCzk);
 }
 const same=projectFireBudgetImpact(input,schedule.map(row=>({...row,dcaPlannedCzk:1000,dcaFundedCzk:1000})));
 assert.equal(same.final.baselineRealCzk,same.final.plannedRealCzk);
 assert.equal(same.budgetImpactRealCzk,0);
});
test("already retired has no replacement; malformed, incomplete or out-of-order schedules fail closed",()=>{
 const retired=projectFireBudgetImpact({...base,retirementAfterYears:0},[]);
 assert.equal(retired.replacedMonths,0);
 assert.equal(retired.final.fundedRealCzk,base.initialCzk);
 assert.equal(projectFireBudgetImpact(base,schedule.slice(0,11)),null);
 assert.equal(projectFireBudgetImpact(base,[...schedule].reverse()),null);
 assert.equal(projectFireBudgetImpact(base,[{...schedule[0],dcaFundedCzk:2000},...schedule.slice(1)]),null);
 assert.equal(projectFireBudgetImpact(base,[{...schedule[0],dcaPlannedCzk:NaN},...schedule.slice(1)]),null);
});

test("two-year schedule replaces contributions for both years and resumes the original growth clock",()=>{
 const input={...base,retirementAfterYears:3,years:4};
 const second=schedule.map(r=>({...r,month:r.month.replace("2027","2028"),dcaPlannedCzk:1800,dcaFundedCzk:1200}));
 const extended=[...schedule,...second];
 const r=projectFireBudgetImpact(input,extended,24);
 assert.equal(r.replacedMonths,24);
 assert.equal(r.scheduledDcaShortfallCzk,15600);
 assert.ok(Math.abs(r.points[2].plannedRealCzk-49600)<1e-8);
 assert.ok(Math.abs(r.points[2].fundedRealCzk-34000)<1e-8);
 assert.ok(Math.abs(r.final.baselineRealCzk-49720)<1e-8);
 assert.ok(Math.abs(r.final.plannedRealCzk-64120)<1e-8);
 assert.ok(Math.abs(r.final.fundedRealCzk-48520)<1e-8);
 assert.ok(Math.abs(r.budgetImpactRealCzk-15600)<1e-8);
 assert.equal(projectFireBudgetImpact(input,extended.slice(0,23),24),null);
 assert.equal(projectFireBudgetImpact(input,extended,61),null);
});
test("five-year schedule stops at retirement, rather than adding later contributions",()=>{
 const five=Array.from({length:60},(_,i)=>({month:String(2027+Math.floor(i/12))+"-"+String(i%12+1).padStart(2,"0"),dcaPlannedCzk:1500,dcaFundedCzk:800}));
 const r=projectFireBudgetImpact(base,five,60);
 assert.equal(r.replacedMonths,24);
 assert.equal(r.points.length,3);
 assert.equal(r.scheduledDcaShortfallCzk,16800);
 assert.equal(r.final.plannedRealCzk,46000);
 assert.equal(r.final.fundedRealCzk,29200);
 assert.deepEqual(r,projectFireBudgetImpact(base,five.slice(0,24),60));
});
