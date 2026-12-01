import test from "node:test";
import assert from "node:assert/strict";
import {parseLocalAnalysisPeriod} from "../lib/shared/local-analysis-period.ts";
test("strict period query rejects duplicate, unknown and noncanonical values",()=>{
 const url="http://localhost/api/analyst/local";
 assert.equal(parseLocalAnalysisPeriod(url),3);
 for(const n of [3,6,12])assert.equal(parseLocalAnalysisPeriod(url+"?months="+n),n);
 for(const q of ["months=03","months=0","months=24","months=6&months=6","months=6&x=1","months=","months=3.0","months=NaN","months=+3"])assert.equal(parseLocalAnalysisPeriod(url+"?"+q),null);
});
