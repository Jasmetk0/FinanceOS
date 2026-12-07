import test from "node:test";
import assert from "node:assert/strict";
import {gateFixture} from "../scripts/build-ai-scope-gate-training.mjs";
import {challengeFixture} from "../scripts/build-ai-intent-challenge.mjs";
test("gate-only expansion is fixed and disjoint from all prior questions",()=>{
 const f=gateFixture(),p=challengeFixture();
 assert.deepEqual(f,gateFixture());
 assert.equal(f.added.length,48);
 for(const label of ["clarify","unsupported"])assert.equal(f.added.filter(r=>r.label===label).length,24);
 const normalize=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
 const all=[...p.original.trainExpanded,...p.original.validation,...p.original.evaluation,...p.challenge,...f.added];
 assert.equal(all.length,273);
 assert.equal(new Set(all.map(r=>normalize(r.question))).size,273);
});
