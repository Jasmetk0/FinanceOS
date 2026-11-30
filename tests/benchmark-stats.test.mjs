import test from "node:test";
import assert from "node:assert/strict";
import {summarizeSamples,PROFILES} from "../scripts/benchmark-stats.mjs";

test("benchmark percentiles are deterministic and preserve raw input",()=>{
  const values=[7,2,4,1,6,3,5];
  assert.deepEqual(summarizeSamples(values),{samples:7,min:1,median:4,p95:7,max:7});
  assert.deepEqual(values,[7,2,4,1,6,3,5]);
  assert.equal(summarizeSamples([1,2,3,4]).median,2.5);
  assert.equal(summarizeSamples(Array.from({length:20},(_,i)=>i+1)).p95,19);
});
test("invalid metrics fail and synthetic profiles differ substantially",()=>{
  for(const values of [[],[NaN],[Infinity],[-1]])assert.throws(()=>summarizeSamples(values));
  assert.equal(PROFILES.large.transactions,50000);
  assert.equal(PROFILES.small.transactions,2000);
  assert.ok(PROFILES.large.days>PROFILES.small.days);
});
