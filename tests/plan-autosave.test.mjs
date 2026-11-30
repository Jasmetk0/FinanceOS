import test from "node:test";
import assert from "node:assert/strict";
import {createPlanAutosave} from "../lib/shared/plan-autosave-core.ts";
const p=n=>({version:1,dca:[{assetId:"a",label:"A",start:"2027-01-01",frequency:"daily",amountCzk:n}],weights:[],budgets:[]});
const saved=(snapshot,revision="r1")=>({snapshot,revision,updatedAt:"now"});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test("startup and divergent or empty browser cannot overwrite existing database",async()=>{
 let local=p(250),calls=0;
 const w=createPlanAutosave(()=>local,async()=>{calls++;return saved(local);});
 w.changed();assert.equal(calls,0);
 assert.equal(w.enable(saved(p(260))),false);
 w.changed();assert.equal(calls,0);
 assert.equal(w.enable(saved(local)),true);assert.equal(calls,0);
 w.changed();assert.equal(calls,0);
});
test("serialize writes and preserve latest edit during in-flight request",async()=>{
 let local=p(250),calls=[],complete;
 const w=createPlanAutosave(()=>local,(snapshot,revision)=>new Promise(resolve=>{calls.push([snapshot,revision]);complete=resolve;}));
 assert.equal(w.enable(saved(local)),true);
 local=p(260);w.changed();assert.equal(w.getState().status,"saving");
 local=p(270);w.changed();assert.equal(calls.length,1);
 complete(saved(p(260),"r2"));await tick();
 assert.deepEqual(calls,[[p(260),"r1"],[p(270),"r2"]]);
 complete(saved(p(270),"r3"));await tick();
 assert.equal(w.getState().status,"ready");
 assert.equal(w.stop(),true);
});
test("conflict or invalid local data blocks automatic writes with no retry",async()=>{
 let local=p(250),calls=0;
 const w=createPlanAutosave(()=>local,async()=>{calls++;throw Error("conflict");});
 w.enable(saved(local));local=p(260);w.changed();await tick();
 assert.equal(w.getState().status,"blocked");
 local=p(270);w.changed();await tick();assert.equal(calls,1);
});
test("cross-tab pause allows only existing request to finish and drops queued edits",async()=>{
 let local=p(250),calls=0,complete;
 const w=createPlanAutosave(()=>local,()=>new Promise(resolve=>{calls++;complete=resolve;}));
 w.enable(saved(local));local=p(260);w.changed();local=p(270);w.changed();
 w.pause("other tab");assert.equal(w.stop(),false);
 complete(saved(p(260),"r2"));await tick();
 assert.equal(w.getState().status,"blocked");assert.equal(calls,1);
});
