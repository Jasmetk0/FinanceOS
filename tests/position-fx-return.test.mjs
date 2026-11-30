import test from "node:test";
import assert from "node:assert/strict";
import {fxWindows,decomposeFxReturn} from "../lib/shared/position-fx-return.ts";
const p=(date,close,source="csv")=>({date,close,source});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,JSON.stringify({a,b}));
test("price and FX effects multiply; explicit interaction reconciles exactly",()=>{
 const d=decomposeFxReturn({...p("2026-01-02",100),rate:25},{...p("2026-02-02",120),rate:22.5});
 near(d.pricePct,20);near(d.fxPct,-10);near(d.interactionPct,-2);near(d.totalPct,8);
 near(d.pricePct+d.fxPct+d.interactionPct,d.totalPct);
 near(d.startCzk,2500);near(d.endCzk,2700);
});
test("constant FX leaves only local price return, GBX scale cancels in returns",()=>{
 const a={...p("2026-01-02",100),rate:.3},b={...p("2026-02-02",110),rate:.3};
 const d=decomposeFxReturn(a,b);near(d.totalPct,10);near(d.fxPct,0);near(d.startCzk,30);
});
test("completed-price windows clamp month end and reject unavailable full period",()=>{
 const rows=[p("2026-02-28",100),p("2026-03-31",110),p("2026-04-01",999)];
 const w=fxWindows(rows,"2026-04-01");
 assert.equal(w[0].start.date,"2026-02-28");assert.equal(w[0].end.date,"2026-03-31");
 assert.equal(w.find(r=>r.period==="1R").start,null);assert.equal(w.at(-1).start.date,"2026-02-28");
});
test("mixed endpoint sources, duplicate dates and missing positive prices fail closed",()=>{
 const a=p("2026-01-02",100),b=p("2026-02-02",110,"other");
 assert.equal(fxWindows([a,b],"2026-02-03")[0].start,null);
 assert.throws(()=>decomposeFxReturn({...a,rate:25},{...b,rate:25}));
 assert.throws(()=>fxWindows([a,a,b],"2026-02-03"));
 assert.throws(()=>fxWindows([p("2026-01-02",0),b],"2026-02-03"));
 assert.throws(()=>decomposeFxReturn({...a,rate:0},{...p("2026-02-02",110),rate:25}));
});
test("maximum respects ten-year cap and fixed windows are not anchored to today",()=>{
 const w=fxWindows([p("2010-01-01",10),p("2016-01-04",20),p("2025-01-02",100),p("2026-01-02",110)],"2026-11-30");
 assert.equal(w.at(-1).start.date,"2016-01-04");assert.equal(w.find(r=>r.period==="1R").start.date,"2025-01-02");
});
