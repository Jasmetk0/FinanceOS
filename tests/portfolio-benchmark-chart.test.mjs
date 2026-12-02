import test from "node:test";
import assert from "node:assert/strict";
import {buildBenchmarkChart,nearestBenchmarkDate,benchmarkSegments} from "../lib/shared/portfolio-benchmark-chart.ts";
const p=(date,valueCzk)=>({date,valueCzk});
const actual=[p("2026-01-02",100),p("2026-01-06",115)];
const bench=[{id:"sp500",name:"S&P 500",points:[p("2026-01-02",100),p("2026-01-05",120),p("2026-01-06",110)]}];
test("chart preserves missing actual values and exact benchmark dates without interpolation",()=>{
 const d=buildBenchmarkChart(actual,bench);
 assert.deepEqual(d.rows.map(r=>r.values),[[100,100],[null,120],[115,110]]);
 assert.equal(d.actualCount,2);assert.equal(d.min,100);assert.equal(d.max,120);
});
test("different index holidays remain absent on exact tooltip date; actual zero is not null",()=>{
 const d=buildBenchmarkChart([...actual,p("2026-01-03",0)],[...bench,{id:"ndx",name:"Nasdaq",points:[p("2026-01-02",100),p("2026-01-06",125)]}]);
 assert.deepEqual(d.rows.find(r=>r.date==="2026-01-03").values,[0,null,null]);
 assert.deepEqual(d.rows.find(r=>r.date==="2026-01-05").values,[null,120,null]);
});
test("mismatched boundaries, initial values, duplicate dates and invalid values fail closed",()=>{
 assert.throws(()=>buildBenchmarkChart(actual,[{...bench[0],points:bench[0].points.slice(1)}]));
 assert.throws(()=>buildBenchmarkChart(actual,[{...bench[0],points:[p("2026-01-02",99),p("2026-01-06",110)]}]));
 assert.throws(()=>buildBenchmarkChart([...actual,actual[0]],bench));
 assert.throws(()=>buildBenchmarkChart([...actual,p("2026-01-03",NaN)],bench));
 assert.throws(()=>buildBenchmarkChart(actual,[...bench,...bench]));
});
test("nearest date respects actual calendar spacing and breaks tie towards earlier date",()=>{
 const d=buildBenchmarkChart(actual,bench);
 assert.equal(nearestBenchmarkDate(d.rows,Date.parse("2026-01-03")),0);
 assert.equal(nearestBenchmarkDate(d.rows,Date.parse("2026-01-04")),1);
 assert.equal(nearestBenchmarkDate(d.rows,Date.parse("2026-01-05T12:00:00Z")),1);
});
test("model paths break over long gaps instead of connecting invented values",()=>{
 const points=[p("2026-01-02",100),p("2026-01-05",110),p("2026-01-20",120)];
 assert.deepEqual(benchmarkSegments(points),[points.slice(0,2),points.slice(2)]);
});
