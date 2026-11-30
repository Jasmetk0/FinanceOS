import test from "node:test";
import assert from "node:assert/strict";
import {directExposure,evaluatePositionLimits,normalizePositionLimits,parsePositionLimits,readPositionLimits,savePositionLimits} from "../lib/shared/direct-position-risk.ts";
const row=(assetId,valueCzk,provider="a")=>({assetId,valueCzk,provider,symbol:"SAME",name:"Example"});
test("exact asset IDs combine across accounts, never combine same ticker with different ID",()=>{
 const d=directExposure([row("a",30),row("a",20,"b"),row("b",50),row("c",-10),row("d",NaN)]);
 assert.equal(d.total,100);assert.equal(d.excludedCount,2);
 assert.deepEqual(d.positions.map(p=>[p.assetId,p.weightPct]),[["a",50],["b",50]]);
 assert.deepEqual(d.positions[0].providers,["a","b"]);
});
test("threshold equality passes, breach and absent exposure remain distinct",()=>{
 const limits=[{assetId:"a",label:"A",maxWeightPct:40},{assetId:"b",label:"B",maxWeightPct:50},{assetId:"c",label:"C",maxWeightPct:10}];
 const d=evaluatePositionLimits([row("a",50),row("b",50)],limits);
 assert.deepEqual(d.checks.map(c=>[c.status,c.weightPct,c.excessCzk]),[["over",50,10],["within",50,null],["unknown",null,null]]);
});
test("zero and negative exposures cannot produce a reassuring zero weight",()=>{
 const d=evaluatePositionLimits([row("a",0),row("b",-100)],[{assetId:"a",label:"A",maxWeightPct:5}]);
 assert.equal(d.total,0);assert.equal(d.checks[0].status,"unknown");
});
test("limits reject invalid percentages and deduplicate by exact identity",()=>{
 assert.deepEqual(normalizePositionLimits([{assetId:"a",label:"A",maxWeightPct:0},{assetId:"b",label:"B",maxWeightPct:101},{assetId:"c",maxWeightPct:"5"},{assetId:"a",label:"A",maxWeightPct:5},{assetId:"a",label:"A2",maxWeightPct:7}]),[{assetId:"a",label:"A2",maxWeightPct:7}]);
 assert.deepEqual(parsePositionLimits("corrupt"),[]);
});
test("session fallback keeps limits when local writes fail",t=>{
 const fake=new EventTarget();fake.localStorage={getItem:()=>null,setItem:()=>{throw Error("quota");}};
 globalThis.window=fake;t.after(()=>delete globalThis.window);
 const limit=[{assetId:"a",label:"A",maxWeightPct:5}];
 savePositionLimits(limit);assert.deepEqual(parsePositionLimits(readPositionLimits()),limit);
 fake.localStorage.setItem=()=>{};savePositionLimits([]);
});
