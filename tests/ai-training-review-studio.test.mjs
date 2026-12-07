import test from "node:test";
import assert from "node:assert/strict";
import {trainingStudioSnapshot,checkTrainingStudioReview} from "../lib/server/ai-training-review-studio.ts";
import {trainingReviewTemplate,reviewedTrainingExport} from "../lib/server/ai-training-quality.ts";
import {buildTrainingDataset,trainingExamples} from "../lib/server/ai-training-data.ts";
import {approvedQuestionPrompt} from "../lib/server/local-model-probe.ts";
test("studio exposes exactly the authored prompts, structured targets and CLI review identities",()=>{
 const s=trainingStudioSnapshot(),examples=trainingExamples(),dataset=buildTrainingDataset();
 assert.deepEqual(s.review,trainingReviewTemplate());
 assert.deepEqual(s.manifest,dataset.manifest);
 assert.equal(s.rows.length,156);
 for(const [i,row] of s.rows.entries()){
   assert.equal(row.prompt,approvedQuestionPrompt(examples[i].handoff).prompt);
   assert.deepEqual(JSON.parse(row.expectedAnswer),{summary:examples[i].summary,evidenceIds:examples[i].handoff.evidence.map(e=>e.id)});
   assert.equal(row.exampleHash,s.review.cases[i].exampleHash);
 }
 const train=dataset.train.trimEnd().split("\n").map(JSON.parse);
 assert.deepEqual(s.rows.filter(r=>r.split==="train").map(r=>({messages:[{role:"user",content:r.prompt},{role:"assistant",content:r.expectedAnswer}]})),train);
});
test("partial review roundtrips but still blocks export; all-pass test fixture uses exact CLI gate",()=>{
 const r=trainingStudioSnapshot().review;
 r.cases[0].verdict="pass";r.cases[1].verdict="fail";r.cases[1].note="Ověřit výpočet.";
 const c=checkTrainingStudioReview(r);
 assert.deepEqual(c.review,r);assert.equal(c.summary.passed,1);assert.equal(c.summary.failed,1);assert.equal(c.summary.pending,154);
 assert.equal(c.summary.allExamplesMarkedPass,false);assert.throws(()=>reviewedTrainingExport(c.review,"train"));
 for(const row of r.cases){row.verdict="pass";row.note="";}
 const approved=checkTrainingStudioReview(r);
 assert.equal(approved.summary.allExamplesMarkedPass,true);
 assert.equal(approved.summary.reviewAuthenticity,"unverified");
 assert.equal(reviewedTrainingExport(approved.review,"train"),buildTrainingDataset().train);
});
test("reject stale dataset, invalid decisions, missing failure notes, controls and oversized review",()=>{
 const r=trainingReviewTemplate();
 for(const bad of [{...r,datasetHash:"old"},{...r,cases:r.cases.slice(1)},{...r,cases:[{...r.cases[0],verdict:"fail"},...r.cases.slice(1)]},{...r,cases:[{...r.cases[0],note:"bad\nnote"},...r.cases.slice(1)]},{...r,extra:"x".repeat(256*1024)}])assert.throws(()=>checkTrainingStudioReview(bad));
});
