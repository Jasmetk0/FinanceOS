import test from "node:test";
import assert from "node:assert/strict";
import {calculateDietzReport} from "../lib/shared/portfolio-dietz.ts";
import {portfolioDrawdown} from "../lib/shared/portfolio-drawdown.ts";
const v=(date,valueCzk)=>({date,valueCzk});
const f=(date,amountCzk)=>({date,amountCzk});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,JSON.stringify({a,b}));
const report=(values,flows=[])=>calculateDietzReport(values.map((value,i)=>v("2026-01-"+String(i+1).padStart(2,"0"),value)),flows);
test("large deposit and withdrawal do not create a spurious market drawdown",()=>{
 const d=portfolioDrawdown(report([100,200,50],[f("2026-01-02",100),f("2026-01-03",-150)]));
 near(d.maxDrawdownPct,0);near(d.currentDrawdownPct,0);
 assert.equal(d.peakDate,null);assert.equal(d.longestUnderwaterDays,0);
});
test("peak, trough and recovery are based on linked wealth levels",()=>{
 const d=portfolioDrawdown(report([100,120,90,120,130,117]));
 near(d.maxDrawdownPct,-25);near(d.currentDrawdownPct,-10);
 assert.equal(d.peakDate,"2026-01-02");assert.equal(d.troughDate,"2026-01-03");
 assert.equal(d.recoveryDate,"2026-01-04");assert.equal(d.recoveryDays,2);
 assert.equal(d.longestUnderwaterDays,2);assert.equal(d.underwaterDays,1);
});
test("deeper subsequent drawdown resets earlier recovery",()=>{
 const d=portfolioDrawdown(report([100,80,100,120,60]));
 near(d.maxDrawdownPct,-50);assert.equal(d.recoveryDate,null);
 assert.equal(d.peakDate,"2026-01-04");
});
test("invalid linked chain or long gap suppresses all drawdown points",()=>{
 const r=calculateDietzReport([v("2026-01-01",100),v("2026-02-02",90)],[]);
 assert.deepEqual(r.linkedPoints,[]);assert.equal(portfolioDrawdown(r),null);
 assert.equal(portfolioDrawdown(report([100,0,20],[f("2026-01-03",20)])),null);
});
test("terminal loss of all capital is a valid minus 100 percent observation",()=>{
 const d=portfolioDrawdown(report([100,0]));
 near(d.maxDrawdownPct,-100);near(d.currentDrawdownPct,-100);assert.equal(d.recoveryDate,null);
});
