import test from "node:test";
import assert from "node:assert/strict";
import {parseSavingsGoals,updateSavingsGoal,removeSavingsGoal,saveSavingsGoals,summarizeSavingsGoals,SAVINGS_GOALS_KEY} from "../lib/shared/savings-goal-library.ts";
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
