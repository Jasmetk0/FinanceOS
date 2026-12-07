import test from "node:test";
import assert from "node:assert/strict";
import {inspectHoldout,holdoutPromptBatch,holdoutReviewMaterial} from "../lib/server/ai-holdout.ts";
import {buildTrainingDataset,trainingExamples} from "../lib/server/ai-training-data.ts";
import {evaluationFingerprint} from "../lib/server/ai-evaluation.ts";
import {holdoutCases} from "../lib/shared/ai-holdout-cases.ts";
import {spawnSync} from "node:child_process";

test("fixed holdout remains separate from training and development suites",()=>{
 const m=inspectHoldout(),d=buildTrainingDataset();
 assert.deepEqual(inspectHoldout(),m);
 assert.equal(m.caseCount,10);assert.equal(m.topics.length,5);
 assert.ok(m.topics.every(t=>t.count===2));
 assert.equal(m.excluded.trainingCount,156);assert.equal(m.excluded.developmentCount,40);
 assert.equal(m.excluded.developmentFingerprint,evaluationFingerprint());
 assert.notEqual(m.fingerprint,evaluationFingerprint());
 assert.ok(Object.values(m.checks).every(Boolean));
 assert.equal(m.trainingEligible,false);assert.equal(m.deployable,false);
 assert.equal(d.manifest.train.count,128);assert.equal(d.manifest.validation.count,28);
 const ids=new Set(trainingExamples().map(c=>c.id));
 assert.ok(holdoutCases().every(c=>!ids.has(c.id)));
});
test("prompt export has no answer key and review material binds same suite",()=>{
 const p=holdoutPromptBatch(),r=holdoutReviewMaterial();
 assert.equal(p.fingerprint,r.fingerprint);assert.equal(p.suite,r.suite);
 assert.deepEqual(p.cases.map(c=>c.id),r.cases.map(c=>c.id));
 assert.ok(p.cases.every(c=>Object.keys(c).sort().join(",")==="id,prompt"));
 assert.ok(r.cases.every(c=>c.rubric.length&&c.critical.length));
 const run=(...args)=>spawnSync(process.execPath,["scripts/inspect-ai-holdout.mjs",...args],{encoding:"utf8",maxBuffer:4*1024*1024});
 const result=run("manifest");assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout),inspectHoldout());
 assert.equal(run("prompts","extra").status,2);assert.equal(run("unknown").status,2);
});
