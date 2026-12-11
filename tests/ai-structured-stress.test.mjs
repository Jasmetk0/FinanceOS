import test from "node:test";
import assert from "node:assert/strict";
import {structuredStressCases} from "../scripts/build-ai-structured-stress.mjs";
import {runStructuredStress} from "../scripts/benchmark-ai-structured-stress.mjs";
test("stress inventory is distinct, balanced and evaluation only",()=>{
 const cases=structuredStressCases();
 assert.equal(cases.length,48);
 for(const scope of ["budget","portfolio","position","goal"]){
   const rows=cases.filter(c=>c.scope===scope);
   assert.equal(rows.length,12);
   assert.ok(rows.some(c=>c.expected.mode==="values"));
   assert.ok(rows.some(c=>c.expected.mode==="withhold"));
 }
});
test("stress diagnostic preserves all observations and deterministic fixture identity",()=>{
 const a=runStructuredStress(),b=runStructuredStress();
 assert.equal(a.fixtureSha256,b.fixtureSha256);
 assert.equal(a.total.count,48);
 assert.equal(a.observations.length,48);
 assert.equal(a.total.passed,a.observations.filter(o=>o.passed).length);
 assert.equal(a.total.critical,a.observations.filter(o=>o.critical).length);
 const withoutTiming=value=>{const row={...value};delete row.elapsedMs;return row;};
 assert.deepEqual(a.observations.map(withoutTiming),b.observations.map(withoutTiming));
 assert.equal(a.trainingEligible,false);
 assert.equal(a.independentReview,false);
 assert.equal(a.executionAuthorized,false);
 assert.equal(a.deployable,false);
});
test("unchanged previous suites remain strict regression gates",()=>{
 const r=runStructuredStress();
 assert.equal(r.prior.original.total.passed,68,JSON.stringify(r.prior.original.failed));
 assert.equal(r.prior.original.total.critical,0);
 assert.equal(r.prior.challenge.total.passed,40,JSON.stringify(r.prior.challenge.failed));
 assert.equal(r.prior.challenge.total.critical,0);
 // New observations intentionally do not gate on an arbitrary pass target.
});
