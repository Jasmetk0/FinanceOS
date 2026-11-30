import test from "node:test";
import assert from "node:assert/strict";
import {historicalRowsToCzk} from "../lib/shared/historical-index-czk.ts";
import {replayHistoricalIndex} from "../lib/shared/historical-index-replay.ts";
const row=(id,currency,points=[{date:"2020-01-30",close:100},{date:"2020-02-03",close:110}])=>({id,currency,points,source:"test",warning:null});
const asOf="2020-02-04";
test("daily FX is applied per observed close and shared across indices",async()=>{
 const calls=[];const rows=await historicalRowsToCzk([row("a","USD"),row("b","EUR")],asOf,async d=>{calls.push(d);return {USD:d==="2020-01-30"?20:25,EUR:24};});
 assert.deepEqual(calls.sort(),["2020-01-30","2020-02-03"]);
 assert.deepEqual(rows[0].points.map(p=>p.close),[2000,2750]);assert.deepEqual(rows[1].points.map(p=>p.close),[2400,2640]);
 assert.ok(rows.every(r=>r.currency==="CZK"));
 const r=replayHistoricalIndex(rows[0].points,"2020-01-30","2020-02-03",asOf,1000,0);
 assert.equal(r.final,1375);
});
test("missing FX invalidates the entire affected row, not other rows",async()=>{
 const rows=await historicalRowsToCzk([row("a","USD"),row("b","EUR")],asOf,async d=>d==="2020-01-30"?{USD:20,EUR:25}:{EUR:25});
 assert.equal(rows[0].points.length,0);assert.match(rows[0].warning,/USD/);assert.equal(rows[1].points.length,2);
});
test("exclude current and future dates; disabled and CZK native avoid lookups",async()=>{
 let count=0;const lookup=async()=>{count++;return {USD:20};};
 const r=row("a","USD",[{date:"2020-02-03",close:1},{date:asOf,close:2},{date:"2020-02-05",close:3}]);
 assert.equal((await historicalRowsToCzk([r],asOf,lookup))[0].points.length,1);assert.equal(count,1);
 assert.equal((await historicalRowsToCzk([r],asOf,lookup,false))[0].points.length,0);assert.equal(count,1);
 assert.equal((await historicalRowsToCzk([{...r,currency:"CZK"}],asOf,lookup))[0].points[0].close,1);assert.equal(count,1);
});
test("invalid dates, duplicate closes and nonpositive FX fail closed",async()=>{
 for(const r of [row("a","USD",[{date:"2020-02-30",close:1}]),row("a","USD",[{date:"2020-02-03",close:1},{date:"2020-02-03",close:2}]),row("a","USD")]){
   const [d]=await historicalRowsToCzk([r],asOf,async()=>({USD:0}));assert.equal(d.points.length,0);assert.ok(d.warning);
 }
 await assert.rejects(historicalRowsToCzk([row("a","USD"),row("a","EUR")],asOf,async()=>({})));
});
