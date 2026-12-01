import test from "node:test";
import assert from "node:assert/strict";
import {parseSavingsGoals,updateSavingsGoal,removeSavingsGoal,saveSavingsGoals,SAVINGS_GOALS_KEY} from "../lib/shared/savings-goal-library.ts";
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
