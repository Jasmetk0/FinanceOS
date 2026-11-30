import test from "node:test";
import assert from "node:assert/strict";
import {compareFireScenarios} from "../lib/simulator/fire-scenario-comparison.ts";
import {RETIREMENT_RISK_DEFAULTS,runRetirementMonteCarlo} from "../lib/simulator/risk.ts";
const inputs={...RETIREMENT_RISK_DEFAULTS,currentAge:30,years:5,retirementAfterYears:2,trials:100,seed:42};
const s=(id,overrides={})=>({id,name:"Varianta "+id,inputs:{...inputs,...overrides}});
const basis={currentAge:31,years:6,trials:100,seed:123};
test("shared basis replaces only age axis, horizon, seed and count",()=>{
 const a=s("a"),b=s("b",{monthlyContributionCzk:10000,annualVolatilityPct:25,retirementAfterYears:3});
 const d=compareFireScenarios([a,b],basis);
 for(let i=0;i<2;i++){
   const expected={...[a,b][i].inputs,...basis};
   assert.deepEqual(d.rows[i].inputs,expected);
   assert.deepEqual(d.rows[i].result,runRetirementMonteCarlo(expected));
 }
 assert.equal(a.inputs.seed,42);
 assert.equal(d.rows[1].delta.jointPp,d.rows[1].result.jointSuccessPct-d.rows[0].result.jointSuccessPct);
});
test("identical scenarios have zero differences and exact matched results",()=>{
 const d=compareFireScenarios([s("a"),s("b")],basis);
 assert.deepEqual(d.rows[0].result,d.rows[1].result);
 assert.deepEqual(d.rows[1].delta,{capitalPp:0,fundingPp:0,jointPp:0,medianFinalCzk:0});
});
test("higher contributions at same economics cannot reduce goal or funding success",()=>{
 const d=compareFireScenarios([s("a",{monthlyContributionCzk:0}),s("b",{monthlyContributionCzk:100000})],basis);
 assert.ok(d.rows[1].delta.capitalPp>=0);assert.ok(d.rows[1].delta.fundingPp>=0);assert.ok(d.rows[1].delta.jointPp>=0);assert.ok(d.rows[1].delta.medianFinalCzk>=0);
});
test("reject duplicate IDs, excessive scenarios and retirement outside shared horizon",()=>{
 assert.throws(()=>compareFireScenarios([s("a")],basis));
 assert.throws(()=>compareFireScenarios([s("a"),s("a")],basis));
 assert.throws(()=>compareFireScenarios(["a","b","c","d","e"].map(id=>s(id)),basis));
 assert.throws(()=>compareFireScenarios([s("a"),s("b",{retirementAfterYears:4})],{...basis,years:3}));
});
