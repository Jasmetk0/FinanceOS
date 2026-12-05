import test from "node:test";
import assert from "node:assert/strict";
import {challengeFixture} from "../scripts/build-ai-intent-challenge.mjs";
import {classifierFixture} from "../scripts/build-ai-intent-classifier.mjs";
test("challenge is deterministic, balanced and disjoint from all existing questions",()=>{
 const c=challengeFixture();
 assert.deepEqual(c,challengeFixture());
 assert.deepEqual(c.original,classifierFixture());
 assert.equal(c.challenge.length,60);
 for(const label of c.original.labels)assert.equal(c.challenge.filter(r=>r.label===label).length,4);
 const normalize=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
 const all=[...c.original.trainExpanded,...c.original.validation,...c.original.evaluation,...c.challenge];
 assert.equal(all.length,225);
 assert.equal(new Set(all.map(r=>normalize(r.question))).size,225);
});
