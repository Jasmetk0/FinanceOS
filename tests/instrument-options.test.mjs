import test from "node:test";
import assert from "node:assert/strict";
import {instrumentOptions,INSTRUMENT_OPTION_LIMIT} from "../lib/shared/instrument-options.ts";
const positions=Array.from({length:50000},(_,i)=>({assetId:"asset-"+i,label:"Žeton "+i}));
const label=p=>p.label;
test("50k positions render only first 50 options without changing input",()=>{
 const r=instrumentOptions(positions,"","",label);
 assert.equal(r.matchingCount,50000);assert.equal(r.visible.length,INSTRUMENT_OPTION_LIMIT);
 assert.equal(r.visible[49],positions[49]);assert.equal(positions.length,50000);
});
test("exact ID is first even if many substring matches",()=>{
 const r=instrumentOptions(positions,"  ASSET-49  ","",label);
 assert.equal(r.visible[0],positions[49]);assert.ok(r.visible.length<=50);
 assert.equal(instrumentOptions(positions,"asset-49999","",label).visible[0],positions[49999]);
});
test("accent-insensitive label search and no matches",()=>{
 assert.equal(instrumentOptions(positions,"zeton 49999","",label).visible[0],positions[49999]);
 assert.deepEqual(instrumentOptions(positions,"not found","",label),{matchingCount:0,visible:[]});
});
test("selection remains accessible when outside query or cap; no duplicates",()=>{
 const r=instrumentOptions(positions,"asset-1","asset-49999",label);
 assert.equal(r.visible.at(-1),positions[49999]);assert.equal(r.visible.length,51);
 assert.equal(new Set(r.visible.map(p=>p.assetId)).size,51);
 assert.equal(instrumentOptions(positions,"none","asset-49999",label).visible[0],positions[49999]);
 assert.equal(instrumentOptions(positions,"asset-49999","asset-49999",label).visible.length,1);
});
