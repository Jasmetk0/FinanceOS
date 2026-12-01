import test from "node:test";
import assert from "node:assert/strict";
import {summarizeCombinedPlan} from "../lib/shared/combined-plan-budget.ts";
const p=(start,amountCzk)=>({assetId:"a",label:"A",frequency:"daily",start,amountCzk});
const library={version:1,records:[{id:"g",name:"Goal",deadline:"2028-02-01",targetCzk:50000,reservedCzk:0,monthlyCzk:2000}]};
test("combined full months respect leap days, phase changes and inclusive goal deadline",()=>{
 const phases=[p("2027-01-01",250),p("2028-02-01",260),p("2028-03-01",0)];
 const before=JSON.stringify({phases,library});
 const r=summarizeCombinedPlan(phases,library,"2027-12-15",9000);
 assert.equal(r.rows.length,12);
 assert.deepEqual(r.rows.slice(0,3),[
 {month:"2028-01",dcaCzk:7750,goalsCzk:2000,totalCzk:9750,budgetRemainingCzk:-750},
 {month:"2028-02",dcaCzk:7540,goalsCzk:2000,totalCzk:9540,budgetRemainingCzk:-540},
 {month:"2028-03",dcaCzk:0,goalsCzk:0,totalCzk:0,budgetRemainingCzk:9000},
 ]);
 assert.equal(r.dcaCzk,15290);assert.equal(r.goalsCzk,4000);assert.equal(r.totalCzk,19290);
 assert.equal(r.peakMonthlyCzk,9750);assert.equal(r.overBudgetMonths,2);
 assert.equal(JSON.stringify({phases,library}),before);
});
test("combined plan spans two calendar years and distinguishes absent and zero budget",()=>{
 const phases=[p("2026-01-01",100)];
 const empty={version:1,records:[]};
 const r=summarizeCombinedPlan(phases,empty,"2026-11-30");
 assert.equal(r.rows[0].month,"2026-12");assert.equal(r.rows.at(-1).month,"2027-11");
 assert.equal(r.rows[0].budgetRemainingCzk,null);
 assert.equal(r.totalCzk,36500);
 assert.equal(summarizeCombinedPlan(phases,empty,"2026-11-30",0).overBudgetMonths,12);
 assert.equal(summarizeCombinedPlan(phases,empty,"2026-02-30",0),null);
 assert.equal(summarizeCombinedPlan(phases,empty,"2026-11-30",-1),null);
 assert.equal(summarizeCombinedPlan([...phases,...phases],empty,"2026-11-30"),null);
 assert.deepEqual(summarizeCombinedPlan([],empty,"2200-12-31").rows,[]);
});
