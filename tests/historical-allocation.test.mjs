import test from "node:test";
import assert from "node:assert/strict";
import {buildHistoricalAllocation} from "../lib/shared/historical-allocation.ts";
const row=(assetId,estimatedValueCzk,assetClass="stock",symbol=assetId)=>({assetId,estimatedValueCzk,assetClass,symbol});
test("weights normalize only positive finite valued evidence, never unknown assets",()=>{
 const a=buildHistoricalAllocation([row("a",30,"stock","SAME"),row("b",70,"etf","SAME"),row("c",null),row("d",0),row("e",-4),row("f",Infinity)]);
 assert.equal(a.totalCzk,100);assert.equal(a.valuedCount,2);assert.equal(a.excludedCount,4);
 assert.deepEqual(a.classes.map(x=>[x.label,x.share]),[["etf",.7],["stock",.3]]);
 assert.deepEqual(a.positions.map(x=>x.id),["asset:b","asset:a"]);
 assert.notEqual(a.positions[0].label,a.positions[1].label);
});
test("bounded chart retains full subtotal, count and denominator",()=>{
 const input=Array.from({length:400},(_,i)=>row("asset"+i,i+1));
 const a=buildHistoricalAllocation(input);
 assert.equal(a.totalCzk,80200);assert.equal(a.positions.length,9);
 assert.equal(a.positions[8].count,392);
 assert.equal(a.positions.reduce((sum,x)=>sum+x.valueCzk,0),a.totalCzk);
 assert.ok(Math.abs(a.positions.reduce((sum,x)=>sum+x.share,0)-1)<1e-12);
 assert.deepEqual(a,buildHistoricalAllocation([...input].reverse()));
});
test("empty, duplicate and overflowing totals fail closed",()=>{
 for(const rows of [[],[row("a",null)],[row("a",1),row("a",1)],[row("a",Number.MAX_VALUE),row("b",Number.MAX_VALUE)]])assert.equal(buildHistoricalAllocation(rows),null);
});
