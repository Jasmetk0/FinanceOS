import test from "node:test";
import assert from "node:assert/strict";
import {normalizeBenchmarkPeriod,benchmarkPeriodStart,selectBenchmarkWindow} from "../lib/shared/benchmark-period.ts";
const v=(date,valueCzk)=>({date,valueCzk});
const series=dates=>({points:dates.map(date=>({date,close:100}))});
test("allowlisted periods clamp leap day and cap maximum at ten years",()=>{
 assert.equal(normalizeBenchmarkPeriod("anything"),"1R");
 assert.equal(normalizeBenchmarkPeriod(["MAX"]),"1R");
 assert.equal(benchmarkPeriodStart("2028-02-29","1R"),"2027-02-28");
 assert.equal(benchmarkPeriodStart("2026-11-30","MAX"),"2016-11-30");
 assert.throws(()=>benchmarkPeriodStart("2026-02-30","3R"));
});
test("longer window uses only common dates and excludes current day",()=>{
 const dates=["2022-01-03","2024-01-03","2025-12-01","2026-11-27","2026-11-30"];
 const valuations=dates.map((d,i)=>v(d,100+i));
 const rows=[series(dates),series(dates.slice(1))];
 const short=selectBenchmarkWindow(valuations,rows,"2026-11-30","1R");
 assert.equal(short.start.date,"2025-12-01");assert.equal(short.end.date,"2026-11-27");
 const long=selectBenchmarkWindow(valuations,rows,"2026-11-30","5R");
 assert.equal(long.start.date,"2024-01-03");assert.equal(long.commonCount,3);
});
test("zero initial valuation is skipped, a zero final value remains valid",()=>{
 const dates=["2026-01-02","2026-01-05","2026-01-06"];
 const r=selectBenchmarkWindow([v(dates[0],0),v(dates[1],100),v(dates[2],0)],[series(dates)],"2026-11-30","1R");
 assert.equal(r.start.date,dates[1]);assert.equal(r.end.valueCzk,0);
});
test("missing index or only one positive endpoint never creates a comparison",()=>{
 const dates=["2026-01-02","2026-01-05"];
 const valuations=[v(dates[0],100),v(dates[1],200)];
 assert.equal(selectBenchmarkWindow(valuations,[series(dates),series([])],"2026-11-30","MAX").start,null);
 assert.equal(selectBenchmarkWindow([v(dates[0],0),v(dates[1],200)],[series(dates)],"2026-11-30","MAX").start,null);
});
