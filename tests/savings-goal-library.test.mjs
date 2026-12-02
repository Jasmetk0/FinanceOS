import test from "node:test";
import assert from "node:assert/strict";
import {parseSavingsGoals,updateSavingsGoal,updateSavingsGoalIfUnchanged,removeSavingsGoalIfUnchanged,removeSavingsGoal,saveSavingsGoals,summarizeSavingsGoals,simulateSavingsGoalAllocation,SAVINGS_GOALS_KEY} from "../lib/shared/savings-goal-library.ts";
const empty={version:1,records:[]};
const goal={id:"home",name:" Bydlení ",deadline:"2028-01-01",targetCzk:500000,reservedCzk:50000,monthlyCzk:10000};
test("library adds, updates and removes specific goals without mutating other goals",()=>{
 const a=updateSavingsGoal(empty,goal);
 const b=updateSavingsGoal(a,{...goal,id:"reserve",name:"Rezerva"});
 const c=updateSavingsGoal(b,{...goal,monthlyCzk:12500.126});
 assert.equal(c.records[0].name,"Bydlení");
 assert.equal(c.records[0].monthlyCzk,12500.13);
 assert.deepEqual(c.records[1],b.records[1]);
 assert.equal(a.records[0].monthlyCzk,10000);
 assert.deepEqual(removeSavingsGoal(c,"home").records,[c.records[1]]);
 assert.deepEqual(empty.records,[]);
 assert.throws(()=>removeSavingsGoal(c,"missing"),RangeError);
});
test("reject malformed, duplicate and oversized records without silently discarding them",()=>{
 for(const patch of [{id:"bad id"},{name:" "},{deadline:"2027-02-29"},{targetCzk:0},{monthlyCzk:-1},{reservedCzk:"10"}])
   assert.throws(()=>parseSavingsGoals(JSON.stringify({version:1,records:[{...goal,...patch}]})),RangeError);
 assert.throws(()=>parseSavingsGoals(JSON.stringify({version:1,records:[goal,goal]})),RangeError);
 assert.throws(()=>parseSavingsGoals(JSON.stringify({version:1,records:Array.from({length:51},(_,i)=>({...goal,id:"g"+i}))})),RangeError);
 assert.equal(parseSavingsGoals(JSON.stringify({version:1,records:[{...goal,deadline:"2020-01-01"}]})).records.length,1);
});
test("ordinary storage writes reject stale and corrupt records; failures are not swallowed",()=>{
 const prior=Object.getOwnPropertyDescriptor(globalThis,"window");
 let stored=JSON.stringify(empty),writes=0,events=0,fail=false;
 Object.defineProperty(globalThis,"window",{configurable:true,value:{localStorage:{
   getItem:key=>{assert.equal(key,SAVINGS_GOALS_KEY);return stored;},
   setItem:(key,value)=>{assert.equal(key,SAVINGS_GOALS_KEY);if(fail)throw Error("quota");stored=value;writes++;},
 },dispatchEvent:()=>events++}});
 try{
   const next=updateSavingsGoal(empty,goal);
   saveSavingsGoals(stored,next);
   assert.equal(writes,1);assert.equal(events,1);
   assert.throws(()=>saveSavingsGoals(JSON.stringify(empty),empty),/jiné kartě/);
   stored="broken";assert.throws(()=>saveSavingsGoals(stored,empty));assert.equal(writes,1);
   stored=JSON.stringify(empty);fail=true;
   assert.throws(()=>saveSavingsGoals(stored,next),/quota/);assert.equal(events,1);
 }finally{if(prior)Object.defineProperty(globalThis,"window",prior);else delete globalThis.window;}
});

test("combined goals budget respects overlapping deadlines and never reallocates surplus",()=>{
 const library={version:1,records:[
   {...goal,id:"a",deadline:"2027-02-01",targetCzk:10000,reservedCzk:12000,monthlyCzk:1000},
   {...goal,id:"b",deadline:"2027-03-15",targetCzk:10000,reservedCzk:0,monthlyCzk:2000},
   {...goal,id:"c",deadline:"2026-11-30",targetCzk:5000,reservedCzk:1000,monthlyCzk:500},
 ]};
 const before=JSON.stringify(library);
 const s=summarizeSavingsGoals(library,"2026-12-01",2500);
 assert.equal(s.targetCzk,25000);assert.equal(s.reservedCzk,13000);assert.equal(s.remainingCzk,14000);
 assert.equal(s.overdueCount,1);assert.equal(s.overdueUnfundedCount,1);
 assert.equal(s.projectedCoveredCount,1);assert.equal(s.futureShortfallCzk,4000);
 assert.deepEqual(s.months.slice(0,4),[
   {date:"2027-01-01",plannedCzk:3000,goalCount:2,budgetRemainingCzk:-500},
   {date:"2027-02-01",plannedCzk:3000,goalCount:2,budgetRemainingCzk:-500},
   {date:"2027-03-01",plannedCzk:2000,goalCount:1,budgetRemainingCzk:500},
   {date:"2027-04-01",plannedCzk:0,goalCount:0,budgetRemainingCzk:2500},
 ]);
 assert.equal(s.totalPlannedCzk,8000);assert.equal(s.overBudgetMonths,2);
 assert.equal(JSON.stringify(library),before);
});
test("combined budget distinguishes unspecified and zero limits, handles terminal years",()=>{
 const library={version:1,records:[{...goal,deadline:"2200-12-31",monthlyCzk:100.01}]};
 assert.equal(summarizeSavingsGoals(library,"2200-11-30").months[0].budgetRemainingCzk,null);
 assert.equal(summarizeSavingsGoals(library,"2200-11-30",0).months[0].budgetRemainingCzk,-100.01);
 assert.deepEqual(summarizeSavingsGoals(library,"2200-12-31",0).months,[]);
 assert.equal(summarizeSavingsGoals(library,"2026-02-30",100),null);
 assert.equal(summarizeSavingsGoals(library,"2026-12-01",-1),null);
});

test("priority is optional and ordinary legacy goals retain their canonical shape",()=>{
 const legacy=updateSavingsGoal(empty,goal);
 assert.equal(legacy.records[0].priority,undefined);
 assert.deepEqual(updateSavingsGoal(empty,{...goal,priority:"normal"}),legacy);
 assert.equal(updateSavingsGoal(empty,{...goal,priority:"high"}).records[0].priority,"high");
 assert.throws(()=>updateSavingsGoal(empty,{...goal,priority:"urgent"}),RangeError);
});
test("priority allocation respects saved limits, deadline and funding caps",()=>{
 const library={version:1,records:[
   {...goal,id:"low",priority:"low",deadline:"2027-01-01",targetCzk:10000,reservedCzk:0,monthlyCzk:2000},
   {...goal,id:"normal",deadline:"2027-02-01",targetCzk:10000,reservedCzk:0,monthlyCzk:2000},
   {...goal,id:"high",priority:"high",deadline:"2027-03-01",targetCzk:2500,reservedCzk:500,monthlyCzk:1500},
 ]};
 const before=JSON.stringify(library);
 const r=simulateSavingsGoalAllocation(library,"2026-12-01",2500);
 assert.deepEqual(r.goals.map(g=>[g.id,g.firstMonthCzk,g.totalAllocatedCzk,g.remainingCzk]),[
   ["high",1500,2000,0],["normal",1000,3000,7000],["low",0,0,10000],
 ]);
 assert.deepEqual(r.months.slice(0,3).map(m=>[m.allocatedCzk,m.unusedCzk]),[[2500,0],[2500,0],[0,2500]]);
 assert.equal(r.totalAllocatedCzk,5000);assert.equal(r.unusedCzk,25000);
 assert.equal(JSON.stringify(library),before);
});
test("equal priority uses deadline then ID; zero budget and terminal calendar are safe",()=>{
 const library={version:1,records:["b","a","c"].map(id=>({...goal,id,deadline:id==="c"?"2027-02-01":"2027-01-01",targetCzk:100,reservedCzk:0,monthlyCzk:100}))};
 assert.deepEqual(simulateSavingsGoalAllocation(library,"2026-12-01",100).goals.map(g=>[g.id,g.totalAllocatedCzk]),[["a",100],["b",0],["c",100]]);
 assert.equal(simulateSavingsGoalAllocation(library,"2026-12-01",0).totalAllocatedCzk,0);
 assert.equal(simulateSavingsGoalAllocation(library,"2026-12-01",-1),null);
 assert.deepEqual(simulateSavingsGoalAllocation(library,"2200-12-31",100).months,[]);
});

test("editing baseline rejects a conflicting update or deletion but preserves unrelated changes",()=>{
 const original=updateSavingsGoal(empty,goal);
 const baseline=original.records[0];
 const draft={...baseline,monthlyCzk:15000};
 const concurrent=updateSavingsGoal(original,{...baseline,reservedCzk:70000});
 assert.throws(()=>updateSavingsGoalIfUnchanged(concurrent,draft,baseline),/mezitím změnil/);
 assert.throws(()=>removeSavingsGoalIfUnchanged(concurrent,baseline),/mezitím změnil/);
 assert.throws(()=>updateSavingsGoalIfUnchanged(empty,draft,baseline),/odstraněn/);
 assert.throws(()=>updateSavingsGoalIfUnchanged(original,draft,null),/mezitím změnil/);
 const unrelated=updateSavingsGoal(original,{...goal,id:"other",name:"Rezerva"});
 const saved=updateSavingsGoalIfUnchanged(unrelated,draft,baseline);
 assert.equal(saved.records[0].monthlyCzk,15000);
 assert.deepEqual(saved.records[1],unrelated.records[1]);
 assert.deepEqual(removeSavingsGoalIfUnchanged(unrelated,baseline).records,[unrelated.records[1]]);
 const created=updateSavingsGoalIfUnchanged(unrelated,{...goal,id:"new"},null);
 assert.equal(created.records.length,3);
 assert.deepEqual(original.records,[baseline]);
});
