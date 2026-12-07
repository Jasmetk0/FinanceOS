import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {buildSemanticOperationCorpus,normalizeSemanticQuestion,evaluationQuestions} from "../scripts/export-ai-semantic-operation-corpus.mjs";
import {buildSemanticDiversityCorpus,buildSemanticDiversityManifest} from "../scripts/export-ai-semantic-diversity-corpus.mjs";
test("v2 adds 164 training-only rows and leaves v1 and both evaluation splits unchanged",()=>{
 const base=buildSemanticOperationCorpus(),rows=buildSemanticDiversityCorpus(),m=buildSemanticDiversityManifest();
 assert.deepEqual(rows.slice(0,base.length),base);
 assert.equal(rows.length,398);
 assert.equal(m.addedTrainRows,164);
 assert.equal(m.splits.train.rows,254);
 assert.equal(m.splits.train.operationCandidates,198);
 assert.equal(m.splits.train.abstentions,56);
 assert.equal(m.splits.train.families,115);
 for(const split of ["validation","test"]){
   assert.deepEqual(rows.filter(r=>r.split===split),base.filter(r=>r.split===split));
   assert.equal(m.splits[split].rows,72);
 }
 assert.equal(m.validationFrozen,true);assert.equal(m.testFrozen,true);
 assert.equal(m.trainingApproved,false);assert.equal(m.deployable,false);
 assert.equal(m.semanticPlanComplete,false);assert.equal(m.independentReview,false);
});
test("each positive class has four new examples across two new families and no normalized evaluation overlap",()=>{
 const rows=buildSemanticDiversityCorpus(),newRows=rows.slice(234);
 const ids=new Set(rows.filter(r=>r.target.operation).map(r=>r.target.operation));
 assert.equal(ids.size,33);
 for(const id of ids){
   const selected=newRows.filter(r=>r.target.operation===id);
   assert.equal(selected.length,4,id);
   assert.equal(new Set(selected.map(r=>r.family)).size,2,id);
   assert.equal(rows.filter(r=>r.split==="train"&&r.target.operation===id).length,6,id);
 }
 assert.equal(newRows.filter(r=>r.target.kind==="abstain").length,32);
 assert.ok(newRows.every(r=>r.split==="train"));
 const excluded=new Set(evaluationQuestions().map(normalizeSemanticQuestion));
 const seen=new Set(),families=new Map();
 for(const row of rows){
   const key=normalizeSemanticQuestion(row.question);
   assert.ok(!seen.has(key)&&!excluded.has(key),row.id);
   seen.add(key);
   assert.ok(!families.has(row.family)||families.get(row.family)===row.split);
   families.set(row.family,row.split);
 }
 assert.equal(families.size,185);
 assert.deepEqual(buildSemanticDiversityCorpus(),rows);
 assert.deepEqual(buildSemanticDiversityManifest(),buildSemanticDiversityManifest());
});
test("versioned research export is deterministic and requires explicit research flag",()=>{
 const path="scripts/export-ai-semantic-diversity-corpus.mjs";
 for(const mode of ["train","validation","test","manifest"]){
   const r=spawnSync(process.execPath,[path,mode,"--synthetic-research-only"],{encoding:"utf8"});
   assert.equal(r.status,0,r.stderr);
   if(mode==="manifest")assert.deepEqual(JSON.parse(r.stdout),buildSemanticDiversityManifest());
   else assert.deepEqual(r.stdout.trim().split("\n").map(x=>JSON.parse(x)),buildSemanticDiversityCorpus().filter(x=>x.split===mode));
 }
 for(const args of [[],["train"],["train","--approved"],["all","--synthetic-research-only"],["test","--synthetic-research-only","extra"]]){
   const r=spawnSync(process.execPath,[path,...args],{encoding:"utf8"});
   assert.equal(r.status,2);assert.equal(r.stdout,"");
 }
});
