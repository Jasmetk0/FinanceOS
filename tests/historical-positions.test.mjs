import test from "node:test";
import assert from "node:assert/strict";
import {buildHistoricalPositionEvidence,parseHistoricalPositions,HISTORICAL_POSITION_LIMIT} from "../lib/shared/historical-positions.ts";
const start="2026-09-30",end="2026-11-30";
const row=(assetId,quantity,close,extra={})=>({assetId,symbol:"SAME",netTradeQuantity:quantity,exactCloseCzk:close,estimatedValueCzk:quantity>0&&close>0?quantity*close:null,missingQuantityCount:0,otherQuantityEvents:0,...extra});
const parse=(a,b)=>parseHistoricalPositions(buildHistoricalPositionEvidence(start,end,a,b),start,end);
test("exact identity and signed changes, no cross-ticker joins",()=>{
 const r=parse([row("a",2,50),row("b",1,100)],[row("a",3,60),row("b",1,120)]);
 assert.equal(r.rows.length,2);
 assert.equal(r.comparableWeights,true);
 const a=r.rows.find(x=>x.assetId==="a");
 assert.equal(a.quantityChange,1);assert.equal(a.valueChangeCzk,80);assert.equal(a.weightChangePp,10);
 assert.equal(r.rows.find(x=>x.assetId==="b").weightChangePp,-10);
});
test("missing prices and missing rows never become zero; weight differences suppressed",()=>{
 const r=parse([row("a",2,50),row("b",1,100)],[row("a",3,null),row("c",1,100)]);
 assert.equal(r.comparableWeights,false);assert.equal(r.commonCount,0);
 assert.equal(r.rows.find(x=>x.assetId==="a").quantityChange,1);
 assert.ok(r.rows.every(x=>x.valueChangeCzk===null&&x.weightChangePp===null));
 assert.equal(r.rows.find(x=>x.assetId==="b").last,null);
 const flagged=parse([row("a",2,50)],[row("a",3,60,{otherQuantityEvents:1,estimatedValueCzk:null})]);
 assert.equal(flagged.rows[0].quantityChange,null);
});
test("strict evidence validation rejects duplicates, inconsistent values and extra fields",()=>{
 const raw=buildHistoricalPositionEvidence(start,end,[row("a",2,50)],[row("a",3,60)]);
 for(const bad of [{...raw,rows:[...raw.rows,...raw.rows]},{...raw,rows:[{...raw.rows[0],first:{...raw.rows[0].first,valueCzk:101}}]},{...raw,rows:[{...raw.rows[0],first:{...raw.rows[0].first,missingQuantityCount:1}}]},{...raw,rows:[{...raw.rows[0],name:"private"}]}])assert.throws(()=>parseHistoricalPositions(bad,start,end),RangeError);
 assert.throws(()=>buildHistoricalPositionEvidence(start,end,Array.from({length:HISTORICAL_POSITION_LIMIT+1},(_,i)=>row(String(i),1,1)),[]),RangeError);
 assert.throws(()=>buildHistoricalPositionEvidence(start,end,[row("a",1,1),row("a",2,2)],[]),RangeError);
});

test("symmetric attribution separates price and quantity effects and reconciles the change",()=>{
 const cases=[
  [2,50,3,60,25,55],
  [2,50,2,60,20,0],
  [2,50,3,50,0,50],
  [2,50,1,100,75,-75],
  [3,60,2,50,-25,-55],
  [1,100,1,100,0,0]
 ];
 for(const [q0,p0,q1,p1,price,quantity] of cases){
   const r=parse([row("a",q0,p0)],[row("a",q1,p1)]).rows[0];
   assert.deepEqual(r.attribution,{priceEffectCzk:price,quantityEffectCzk:quantity,changeCzk:q1*p1-q0*p0});
   assert.equal(r.attribution.priceEffectCzk+r.attribution.quantityEffectCzk,r.valueChangeCzk);
 }
 const missing=parse([row("a",2,50)],[row("a",3,null)]).rows[0];
 assert.equal(missing.attribution,null);
 const flagged=parse([row("a",2,50)],[row("a",3,60,{otherQuantityEvents:1,estimatedValueCzk:null})]).rows[0];
 assert.equal(flagged.attribution,null);
 assert.equal(parse([row("a",2,50)],[]).rows[0].attribution,null);
});
test("fractional quantities reconcile within numerical precision, and huge cancelling terms fail closed",()=>{
 const r=parse([row("a",.12345678,632.12)],[row("a",.21345678,590.43)]).rows[0];
 assert.ok(r.attribution);
 assert.ok(Math.abs(r.attribution.priceEffectCzk+r.attribution.quantityEffectCzk-r.valueChangeCzk)<1e-10);
 const extreme=parse([row("a",1e-200,1e200)],[row("a",1e200,1e-200)]).rows[0];
 assert.equal(extreme.valueChangeCzk,0);
 assert.equal(extreme.attribution,null);
});
