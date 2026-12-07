import test from "node:test";
import assert from "node:assert/strict";
import {challengeFixture,KINDS} from "../scripts/build-ai-multimetric-challenge.mjs";
import {multiMetricFixture} from "../scripts/build-ai-multimetric.mjs";
import {diversityFixture} from "../scripts/build-ai-multimetric-diversity.mjs";
test("challenge is deterministic, evaluation-only and disjoint within each scope",()=>{
 const f=challengeFixture(),original=multiMetricFixture(),expanded=diversityFixture();
 assert.deepEqual(f,challengeFixture());
 assert.equal(f.trainingEligible,false);assert.equal(f.independentReview,false);
 assert.equal(f.rows.length,96);
 const normalize=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
 for(const [scope,data] of Object.entries(original.scopes)){
   const rows=f.rows.filter(r=>r.scope===scope);
   assert.equal(rows.length,24);
   for(const kind of KINDS)assert.equal(rows.filter(r=>r.kind===kind).length,kind==="paraphrase"?8:4);
   assert.ok(rows.every(r=>r.expected.every(id=>data.labels.includes(id))));
   const all=[...data.train,...data.validation,...data.evaluation,...expanded.added[scope],...rows];
   assert.equal(new Set(all.map(r=>normalize(r.question))).size,all.length);
 }
});
