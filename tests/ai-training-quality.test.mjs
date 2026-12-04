import test from "node:test";
import assert from "node:assert/strict";
import {trainingQuality,trainingReviewTemplate,summarizeTrainingReview,reviewedTrainingExport,trainingReviewIdentity,reviewedTrainingSnapshot} from "../lib/server/ai-training-quality.ts";
import {buildTrainingDataset} from "../lib/server/ai-training-data.ts";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {spawnSync} from "node:child_process";
test("quality report shows scope balance, lexical overlap and exact review identities",()=>{
 const q=trainingQuality();
 assert.deepEqual(trainingQuality(),q);
 assert.equal(q.rows.length,156);assert.equal(q.topics.length,13);
 assert.equal(q.topics.reduce((n,t)=>n+t.train,0),128);
 assert.equal(q.topics.reduce((n,t)=>n+t.validation,0),28);
 assert.equal(q.validationRowsWithTrainQuestionShape,0);
 assert.equal(q.topics.reduce((n,t)=>n+t.trainFamilies,0),22);
 assert.equal(q.topics.reduce((n,t)=>n+t.validationFamilies,0),15);
 assert.ok(q.inputChars.min>0&&q.outputChars.max>q.outputChars.min);
 assert.equal(new Set(q.rows.map(r=>r.exampleHash)).size,156);
 const review=trainingReviewTemplate();
 assert.equal(review.datasetHash,q.datasetHash);
 assert.equal(review.cases.length,156);
 assert.ok(review.cases.every(c=>c.verdict==="pending"));
});
test("review binds exact dataset and each ordered example; pending and failed block reviewed export",()=>{
 const r=trainingReviewTemplate();
 assert.equal(summarizeTrainingReview(r).pending,156);
 assert.throws(()=>reviewedTrainingExport(r,"train"));
 r.cases[0].verdict="fail";assert.throws(()=>summarizeTrainingReview(r));
 r.cases[0].note="Check sign";
 assert.equal(summarizeTrainingReview(r).failed,1);
 assert.throws(()=>reviewedTrainingExport(r,"train"));
 for(const c of r.cases){c.verdict="pass";c.note="";}
 const s=summarizeTrainingReview(r);
 assert.equal(s.passed,156);assert.equal(s.allExamplesMarkedPass,true);assert.equal(s.reviewAuthenticity,"unverified");
 assert.equal(reviewedTrainingExport(r,"train"),buildTrainingDataset().train);
 assert.equal(reviewedTrainingExport(r,"validation"),buildTrainingDataset().validation);
 for(const bad of [{...r,datasetHash:"wrong"},{...r,cases:r.cases.slice(1)},{...r,cases:[{...r.cases[0],exampleHash:"bad"},...r.cases.slice(1)]},{...r,cases:[r.cases[1],r.cases[0],...r.cases.slice(2)]},{...r,extra:true}])assert.throws(()=>summarizeTrainingReview(bad));
});
test("review CLI fails closed on malformed or incomplete review; explicitly confirmed all-pass export",()=>{
 const dir=mkdtempSync(join(tmpdir(),"financeos-review-"));
 try{
   const path=join(dir,"review.json"),script="scripts/review-ai-training-data.mjs";
   const run=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:"utf8",maxBuffer:4*1024*1024});
   const r=trainingReviewTemplate();
   writeFileSync(path,JSON.stringify(r));
   assert.equal(JSON.parse(run("check",path).stdout).pending,156);
   assert.equal(run("export","train",path,"--review-confirmed").status,1);
   for(const c of r.cases)c.verdict="pass";
   writeFileSync(path,JSON.stringify(r));
   assert.equal(run("export","train",path).status,2);
   const out=run("export","train",path,"--review-confirmed");
   assert.equal(out.status,0,out.stderr);assert.equal(out.stdout,buildTrainingDataset().train);
   writeFileSync(path,"x".repeat(256*1024+1));
   assert.equal(run("check",path).status,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("snapshot binds both splits to one all-pass review; hash is canonical and note-sensitive",()=>{
 const r=trainingReviewTemplate();
 assert.throws(()=>reviewedTrainingSnapshot(r));
 for(const c of r.cases)c.verdict="pass";
 const s=reviewedTrainingSnapshot(r),d=buildTrainingDataset();
 assert.deepEqual(s.manifest,d.manifest);assert.equal(s.train,d.train);assert.equal(s.validation,d.validation);
 assert.match(s.review.reviewHash,/^[a-f0-9]{64}$/);
 const reordered={cases:r.cases.map(c=>({note:c.note,verdict:c.verdict,exampleHash:c.exampleHash,id:c.id})),datasetHash:r.datasetHash,schema:r.schema};
 assert.equal(trainingReviewIdentity(reordered).reviewHash,s.review.reviewHash);
 r.cases[0].note="Different explicit review note";
 assert.notEqual(trainingReviewIdentity(r).reviewHash,s.review.reviewHash);
 const dir=mkdtempSync(join(tmpdir(),"financeos-review-snapshot-"));
 try{
   const path=join(dir,"review.json");writeFileSync(path,JSON.stringify(r));
   const run=(...args)=>spawnSync(process.execPath,["scripts/review-ai-training-data.mjs",...args],{encoding:"utf8",maxBuffer:8*1024*1024});
   assert.equal(run("snapshot",path).status,2);
   const result=run("snapshot",path,"--review-confirmed");assert.equal(result.status,0,result.stderr);
   assert.deepEqual(JSON.parse(result.stdout),reviewedTrainingSnapshot(r));
   r.cases[0].verdict="pending";writeFileSync(path,JSON.stringify(r));
   assert.equal(run("snapshot",path,"--review-confirmed").status,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
