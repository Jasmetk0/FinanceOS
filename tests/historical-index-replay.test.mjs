import test from "node:test";
import assert from "node:assert/strict";
import {replayHistoricalIndex} from "../lib/shared/historical-index-replay.ts";
const p=(date,close)=>({date,close});
const rows=[p("2020-01-27",100),p("2020-01-31",100),p("2020-02-03",50),p("2020-02-07",100)];
const run=(monthly=0,initial=1000)=>replayHistoricalIndex(rows,"2020-01-25","2020-02-09","2026-11-30",initial,monthly);
test("exact observed crisis and recovery, no flows match index",()=>{
 const d=run();assert.equal(d.start,"2020-01-27");assert.equal(d.end,"2020-02-07");assert.equal(d.final,1000);assert.equal(d.risk.maxDrawdownPct,-50);assert.equal(d.risk.recoveredAt,"2020-02-07");assert.equal(d.risk.returnPct,0);
});
test("monthly deposit executes after first observed close move; profit excludes deposit",()=>{
 const d=run(100);assert.equal(d.flowCount,1);assert.equal(d.points[2].value,600);assert.equal(d.final,1200);assert.equal(d.deposits,100);assert.equal(d.profit,100);
});
test("withdrawal cannot overdraw and missing amount is explicit",()=>{
 const d=run(-700);assert.equal(d.withdrawn,500);assert.equal(d.shortfall,200);assert.equal(d.final,0);assert.equal(d.firstShortfallDate,"2020-02-03");assert.equal(d.profit,-500);
});
test("reject gaps, missing boundaries, incomplete current day and duplicates",()=>{
 const call=(r,a="2020-01-25",b="2020-02-09",c="2026-11-30")=>replayHistoricalIndex(r,a,b,c,1000,0);
 assert.throws(()=>call([rows[0],rows[3]]));assert.throws(()=>call(rows,"2020-01-01"));
 assert.throws(()=>call(rows,"2020-01-25","2020-02-09","2020-02-09"));
 assert.throws(()=>call([...rows,rows[2]]));assert.throws(()=>call(rows.map((p,i)=>i===1?{...p,close:0}:p)));
});
test("zero initial capital allows later contributions without fictitious return",()=>{
 const d=run(100,0);assert.equal(d.final,200);assert.equal(d.profit,100);assert.ok(d.points.every(p=>p.noFlow===0));
});
