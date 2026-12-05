import test from "node:test";
import assert from "node:assert/strict";
import {classifierFixture} from "../scripts/build-ai-intent-classifier.mjs";
import {fixture} from "../scripts/build-ai-intent-pilot.mjs";
test("expanded training preserves original splits and adds six examples per class",()=>{
 const f=classifierFixture(),old=fixture();
 assert.deepEqual(f,classifierFixture());
 const project=rows=>rows.map(({meta})=>({question:meta.question,label:meta.family,baseline:meta.baselineDecision}));
 assert.deepEqual(f.trainSmall,project(old.train));
 assert.deepEqual(f.validation,project(old.validation));
 assert.deepEqual(f.evaluation,project(old.evaluation));
 assert.deepEqual(f.trainExpanded.slice(0,30),f.trainSmall);
 assert.equal(f.trainExpanded.length,120);
 assert.equal(f.labels.length,15);
 for(const label of f.labels)assert.equal(f.trainExpanded.filter(r=>r.label===label).length,8);
 assert.equal(new Set([...f.trainExpanded,...f.validation,...f.evaluation].map(r=>r.question)).size,165);
});
