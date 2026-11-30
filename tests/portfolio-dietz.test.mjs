import test from "node:test";
import assert from "node:assert/strict";
import {calculateDietzReport} from "../lib/shared/portfolio-dietz.ts";
const v=(date,valueCzk)=>({date,valueCzk});
const f=(date,amountCzk)=>({date,amountCzk});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,JSON.stringify({a,b}));
test("midpoint deposit uses half weight; opening flow excluded and closing flow weight zero",()=>{
 const d=calculateDietzReport([v("2026-01-01",1000),v("2026-01-11",1800)],[f("2026-01-01",5000),f("2026-01-06",500),f("2026-01-11",50)]);
 assert.equal(d.whole.netFlowsCzk,550);assert.equal(d.whole.weightedFlowsCzk,250);
 assert.equal(d.whole.profitCzk,250);near(d.whole.returnPct,20);near(d.linkedPct,20);
});
test("no flows links compounded returns instead of adding percentages",()=>{
 const d=calculateDietzReport([v("2026-01-01",100),v("2026-01-11",120),v("2026-01-21",108)],[]);
 near(d.whole.returnPct,8);near(d.linkedPct,8);
});
test("closing deposit is counted once across adjacent intervals and cannot inflate return",()=>{
 const d=calculateDietzReport([v("2026-01-01",100),v("2026-01-11",210),v("2026-01-21",231)],[f("2026-01-11",100)]);
 near(d.whole.returnPct,31/150*100);near(d.linkedPct,21);
});
test("withdrawal preserves economic sign and reduces weighted capital",()=>{
 const d=calculateDietzReport([v("2026-01-01",1000),v("2026-01-11",880)],[f("2026-01-06",-200)]);
 assert.equal(d.whole.weightedCapitalCzk,900);near(d.whole.returnPct,80/900*100);
});
test("sparse evidence keeps whole-period estimate but suppresses chained estimate",()=>{
 const d=calculateDietzReport([v("2026-01-01",100),v("2026-02-02",110)],[]);
 near(d.whole.returnPct,10);assert.equal(d.linkedPct,null);assert.equal(d.longGaps,1);
});
test("nonpositive weighted capital or exhausted intermediate balance cannot produce a linked estimate",()=>{
 const d=calculateDietzReport([v("2026-01-01",100),v("2026-01-11",50)],[f("2026-01-02",-200)]);
 assert.equal(d.whole.returnPct,null);assert.equal(d.linkedPct,null);
 const zero=calculateDietzReport([v("2026-01-01",100),v("2026-01-11",0),v("2026-01-21",20)],[f("2026-01-15",20)]);
 assert.equal(zero.linkedPct,null);
 const final=calculateDietzReport([v("2026-01-01",100),v("2026-01-11",0)],[]);
 assert.equal(final.linkedPct,-100);
});
test("reject malformed dates, duplicate valuations and invalid cash flows",()=>{
 const rows=[v("2026-01-01",100),v("2026-01-11",110)];
 assert.throws(()=>calculateDietzReport([...rows,rows[0]],[]));
 assert.throws(()=>calculateDietzReport(rows,[f("2026-02-30",100)]));
 assert.throws(()=>calculateDietzReport(rows,[f("2026-01-06",NaN)]));
});
