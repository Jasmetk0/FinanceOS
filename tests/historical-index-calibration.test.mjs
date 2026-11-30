import test from "node:test";
import assert from "node:assert/strict";
import {calibrateHistoricalIndices} from "../lib/shared/historical-index-calibration.ts";
const end=(i)=>new Date(Date.UTC(2022,i+1,0)).toISOString().slice(0,10);
const series=(id,fn,currency="USD")=>({id,name:id,currency,basis:"price",points:Array.from({length:31},(_,i)=>({date:end(i),close:Math.exp(fn(i))}))});
const run=(s,asOf="2024-08-15")=>calibrateHistoricalIndices(s,"2022-01-01",asOf);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,JSON.stringify({a,b}));
test("exact shared completed months and lognormal calibration formulas",()=>{
 const a=series("a",i=>i*.01);
 const d=run([a]);assert.equal(d.count,30);assert.equal(d.start,end(0));assert.equal(d.end,end(30));
 near(d.metrics[0].annualGeometricPct,100*Math.expm1(.12));near(d.metrics[0].annualExpectedPct,100*Math.expm1(.12));near(d.metrics[0].annualLogVolPct,0);
 assert.equal(d.correlations[0][0],null);
});
test("shared log shock correlations and sample variance",()=>{
 const a=series("a",i=>.01*i+.02*(i%2)),b=series("b",i=>-.02*i-.04*(i%2)),c=series("c",i=>.02*i+.04*(i%2));
 const d=run([a,b,c]);near(d.correlations[0][1],-1);near(d.correlations[0][2],1);
 const v=30*.02**2/29;near(d.metrics[0].annualLogVolPct,100*Math.sqrt(12*v));near(d.metrics[0].annualExpectedPct,100*Math.expm1(.12+6*v));
});
test("skip missing month without bridging and reject unfinished current month",()=>{
 const a=series("a",i=>i*.01),b=series("b",i=>i*.02);
 b.points.splice(10,1);
 const d=run([a,b],"2024-07-15");assert.equal(d.count,27);assert.equal(d.skippedGaps,1);
 assert.ok(d.intervals.every(i=>i.start!==end(9)||i.end!==end(11)));assert.equal(d.end,end(29));
});
test("insufficient common evidence yields null; dates outside end-of-month tolerance excluded",()=>{
 const a=series("a",i=>i*.01),b=series("b",i=>i*.02);
 b.points=b.points.slice(0,20);const d=run([a,b]);assert.ok(d.reason);assert.equal(d.metrics[0].annualExpectedPct,null);
 const early=series("early",i=>i*.01);early.points=early.points.map(p=>({...p,date:p.date.slice(0,8)+"15"}));
 assert.equal(run([early]).count,0);
});
test("mixed currencies, duplicates, invalid dates and values reject",()=>{
 const a=series("a",i=>i*.01),b=series("b",i=>i*.01,"EUR");
 assert.throws(()=>run([a,b]));assert.throws(()=>run([a,a]));
 assert.throws(()=>run([{...a,points:[...a.points,a.points[0]]}]));
 assert.throws(()=>run([{...a,points:[{date:"2022-02-30",close:1}]}]));
 assert.throws(()=>run([{...a,points:[{date:end(0),close:0}]}]));
});
