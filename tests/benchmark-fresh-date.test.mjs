import test from "node:test";
import assert from "node:assert/strict";
import { benchmarkDate } from "../scripts/benchmark-fixture.mjs";
test("fresh and stale benchmark dates are explicit and deterministic",()=>{
  assert.equal(benchmarkDate(null,0,2),"2025-12-31T00:00:00.000Z");
  assert.equal(benchmarkDate("2026-11-30",0,2),"2026-11-29T00:00:00.000Z");
  assert.equal(benchmarkDate("2026-11-30",729,730),"2026-11-30T00:00:00.000Z");
  for(const date of ["bad","2026-02-30","2026-2-1"])assert.throws(()=>benchmarkDate(date,0,2));
});
