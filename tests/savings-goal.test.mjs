import test from "node:test";
import assert from "node:assert/strict";
import {calculateSavingsGoal} from "../lib/shared/savings-goal.ts";
const input={asOf:"2026-12-01",deadline:"2027-12-01",targetCzk:100000,reservedCzk:20000,monthlyCzk:5000};
test("goal uses twelve following month boundaries including the deadline",()=>{
 const r=calculateSavingsGoal(input);
 assert.equal(r.deposits,12);assert.equal(r.firstDeposit,"2027-01-01");assert.equal(r.lastDeposit,"2027-12-01");
 assert.equal(r.remainingCzk,80000);assert.equal(r.projectedCzk,80000);assert.equal(r.shortfallCzk,20000);
 assert.equal(r.requiredMonthlyCzk,6666.67);assert.equal(r.additionalMonthlyCzk,1666.67);
 assert.equal(r.fundedPct,20);assert.equal(r.projectedPct,80);assert.equal(r.completionDate,null);
});
test("funded goals, rounding, same-month deadline and zero contributions",()=>{
 const funded=calculateSavingsGoal({...input,monthlyCzk:8000});
 assert.equal(funded.completionDate,"2027-10-01");assert.equal(funded.fundedByDeadline,true);
 const immediate=calculateSavingsGoal({...input,deadline:"2026-12-31",reservedCzk:100000});
 assert.equal(immediate.deposits,0);assert.equal(immediate.requiredMonthlyCzk,0);assert.equal(immediate.completionDate,input.asOf);
 const noTime=calculateSavingsGoal({...input,deadline:"2026-12-31"});
 assert.equal(noTime.requiredMonthlyCzk,null);assert.equal(noTime.shortfallCzk,80000);
 const zero=calculateSavingsGoal({...input,monthlyCzk:0});
 assert.equal(zero.completionDate,null);assert.equal(zero.projectedCzk,20000);
 const cents=calculateSavingsGoal({...input,deadline:"2027-03-01",targetCzk:1,reservedCzk:0,monthlyCzk:0});
 assert.equal(cents.requiredMonthlyCzk,0.34);
});
test("invalid dates and monetary inputs do not produce a funding forecast",()=>{
 for(const patch of [{deadline:"2027-02-29"},{deadline:"2026-11-30"},{targetCzk:0},{targetCzk:0.001},{monthlyCzk:-1},{reservedCzk:Infinity},{targetCzk:1e10},{asOf:"2026-02-30"}])
   assert.equal(calculateSavingsGoal({...input,...patch}),null);
});
