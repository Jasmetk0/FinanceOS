import test from "node:test";
import assert from "node:assert/strict";
import {diversityFixture} from "../scripts/build-ai-multimetric-diversity.mjs";
import {multiMetricFixture} from "../scripts/build-ai-multimetric.mjs";
test("training-only diversity expansion is deterministic and disjoint",()=>{
 const f=diversityFixture(),original=multiMetricFixture();
 assert.deepEqual(f,diversityFixture());
 let count=0;
 for(const [scope,data] of Object.entries(original.scopes)){
   const added=f.added[scope];
   assert.equal(added.length,2*data.labels.length+8);
   assert.equal(added.filter(r=>r.expected.length===0).length,4);
   assert.equal(added.filter(r=>r.expected.length>1).length,4);
   for(const id of data.labels)assert.equal(added.filter(r=>r.expected.length===1&&r.expected[0]===id).length,2);
   const normalize=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
   const all=[...data.train,...data.validation,...data.evaluation,...added];
   assert.equal(new Set(all.map(r=>normalize(r.question))).size,all.length);
   count+=added.length;
 }
 assert.equal(count,76);
});
