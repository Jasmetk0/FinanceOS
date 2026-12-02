import test from "node:test";
import assert from "node:assert/strict";
import {valuationCoverage} from "../lib/shared/portfolio-valuation-coverage.ts";
const v=(date,valueCzk=100)=>({date,valueCzk});
test("counts distinct calendar days, edge gaps and largest elapsed interval",()=>{
 const d=valuationCoverage([v("2026-01-03"),v("2026-01-03"),v("2026-01-05",0),v("2026-01-08"),v("2026-01-11"),v("2025-12-31")],"2026-01-01","2026-01-11");
 assert.deepEqual(d,{requestedStart:"2026-01-01",requestedEnd:"2026-01-10",requestedDays:10,valuationDays:3,first:"2026-01-03",last:"2026-01-08",daysBeforeFirst:2,daysAfterLast:2,maxGapDays:3});
});
test("empty, invalid and single observations cannot imply a measured gap",()=>{
 const empty=valuationCoverage([v("2026-02-30"),v("2026-01-02",NaN),v("2026-01-03",-1)],"2026-01-01","2026-01-11");
 assert.equal(empty.valuationDays,0);assert.equal(empty.first,null);assert.equal(empty.maxGapDays,null);assert.equal(empty.daysBeforeFirst,null);
 const one=valuationCoverage([v("2026-01-02")],"2026-01-01","2026-01-11");
 assert.equal(one.valuationDays,1);assert.equal(one.maxGapDays,null);assert.equal(one.daysAfterLast,8);
});
test("leap day and exclusive as-of boundary",()=>{
 const d=valuationCoverage([v("2024-02-28"),v("2024-02-29"),v("2024-03-01")],"2024-02-28","2024-03-01");
 assert.equal(d.requestedDays,2);assert.equal(d.valuationDays,2);assert.equal(d.maxGapDays,1);
 assert.throws(()=>valuationCoverage([],"2026-02-30","2026-03-10"));
 assert.throws(()=>valuationCoverage([],"2026-01-11","2026-01-11"));
});
