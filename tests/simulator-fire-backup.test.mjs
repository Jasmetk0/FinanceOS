import test from "node:test";
import assert from "node:assert/strict";
import {validateInvestmentPlanSnapshot} from "../lib/shared/investment-plan-snapshot.ts";
import {RETIREMENT_RISK_DEFAULTS} from "../lib/simulator/risk.ts";
import {restoreFireLibrary,readFireLibrary,FIRE_LIBRARY_KEY,FIRE_LIBRARY_EVENT} from "../lib/simulator/fire-scenario-library.ts";
const base={version:1,dca:[],weights:[],budgets:[]};
const fire={version:1,records:[{id:"a",name:"Variant A",inputs:{...RETIREMENT_RISK_DEFAULTS}}]};
test("FIRE library survives canonical backup; legacy and empty shapes remain unchanged",()=>{
 assert.deepEqual(validateInvestmentPlanSnapshot(base),base);
 assert.deepEqual(validateInvestmentPlanSnapshot({...base,fire:{version:1,records:[]}}),base);
 assert.deepEqual(validateInvestmentPlanSnapshot({...base,fire}),{...base,fire});
});
test("reject malformed FIRE libraries instead of silently erasing them",()=>{
 for(const bad of [null,{},[],{...fire,version:2},{...fire,records:[fire.records[0],fire.records[0]]},{...fire,records:[{...fire.records[0],inputs:{}}]}])
   assert.throws(()=>validateInvestmentPlanSnapshot({...base,fire:bad}));
});
test("explicit restore can replace malformed data, not a newer copy; failed writes are reported",()=>{
 const values=new Map([[FIRE_LIBRARY_KEY,"broken"]]),events=[];
 const previous=globalThis.window;
 try{
   globalThis.window={localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)},dispatchEvent:e=>events.push(e.type)};
   assert.throws(()=>restoreFireLibrary("stale",fire));
   assert.equal(readFireLibrary(),"broken");
   restoreFireLibrary("broken",fire);
   assert.deepEqual(JSON.parse(readFireLibrary()),fire);
   assert.deepEqual(events,[FIRE_LIBRARY_EVENT]);
   globalThis.window.localStorage.setItem=()=>{throw new Error("quota");};
   assert.throws(()=>restoreFireLibrary(readFireLibrary(),{version:1,records:[]}),/quota/);
   assert.deepEqual(JSON.parse(readFireLibrary()),fire);
   assert.equal(events.length,1);
 }finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
});
