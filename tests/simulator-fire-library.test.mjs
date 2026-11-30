import test from "node:test";
import assert from "node:assert/strict";
import {parseFireLibrary,addFireScenario,renameFireScenario,removeFireScenario,FIRE_LIBRARY_LIMIT} from "../lib/simulator/fire-scenario-library.ts";
import {RETIREMENT_RISK_DEFAULTS} from "../lib/simulator/risk.ts";
const empty=()=>parseFireLibrary('{"version":1,"records":[]}');
const s=(id="a",name="A",inputs={...RETIREMENT_RISK_DEFAULTS})=>({id,name,inputs});
test("roundtrip preserves all simulation inputs and stable identity, trims name",()=>{
 const a=s("a","  Varianta A  "),r=addFireScenario(empty(),a);
 assert.deepEqual(r.records[0],{...a,name:"Varianta A"});
 assert.deepEqual(parseFireLibrary(JSON.stringify(r)),r);
 a.inputs.seed=99;assert.equal(r.records[0].inputs.seed,RETIREMENT_RISK_DEFAULTS.seed);
});
test("rename and remove preserve other snapshots without mutating input library",()=>{
 const a=addFireScenario(addFireScenario(empty(),s()),s("b","B"));
 const b=renameFireScenario(a,"a","New");
 assert.equal(a.records[0].name,"A");assert.equal(b.records[0].name,"New");
 assert.deepEqual(removeFireScenario(b,"a").records,[a.records[1]]);
 assert.throws(()=>removeFireScenario(a,"missing"));assert.throws(()=>renameFireScenario(a,"a"," "));
});
test("reject malformed or incomplete snapshots, duplicate IDs and invalid format",()=>{
 const bad={...RETIREMENT_RISK_DEFAULTS};delete bad.initialCzk;
 for(const record of [s("a","A",bad),s("a","A",{...RETIREMENT_RISK_DEFAULTS,initialCzk:null}),s("a","A",{...RETIREMENT_RISK_DEFAULTS,retirementAfterYears:100}),s("","A")])
   assert.throws(()=>addFireScenario(empty(),record));
 const r=addFireScenario(empty(),s());assert.throws(()=>addFireScenario(r,s()));
 assert.throws(()=>parseFireLibrary(JSON.stringify({version:1,records:[s(),s()]})));
 assert.throws(()=>parseFireLibrary('{"version":2,"records":[]}'));
 assert.throws(()=>parseFireLibrary("broken"));
});
test("library bound and canonical shape prevent unbounded or extraneous payload",()=>{
 const records=Array.from({length:FIRE_LIBRARY_LIMIT},(_,i)=>s(String(i)));
 const r=parseFireLibrary(JSON.stringify({version:1,records}));
 assert.throws(()=>addFireScenario(r,s("new")));
 assert.throws(()=>parseFireLibrary(JSON.stringify({version:1,records:[...records,s("new")]})));
 const canonical=parseFireLibrary(JSON.stringify({version:1,records:[{...s(),extra:"x",inputs:{...RETIREMENT_RISK_DEFAULTS,other:99}}]}));
 assert.deepEqual(canonical.records,[s()]);
});
