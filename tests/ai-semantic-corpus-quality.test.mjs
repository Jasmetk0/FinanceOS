import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildSemanticCorpusQuality,buildSemanticCorpusReviewTemplate,inspectSemanticCorpusReview,lexicalSimilarity} from "../scripts/audit-ai-semantic-corpus.mjs";
import {buildSemanticDiversityCorpus} from "../scripts/export-ai-semantic-diversity-corpus.mjs";
test("lexical similarity has fixed symmetric bounded scores and ignores diacritics",()=>{
 const a=lexicalSimilarity("Čisté vklady?","ciste vklady");
 assert.equal(a.tokenSimilarityBp,10000);assert.equal(a.characterSimilarityBp,10000);
 const b=lexicalSimilarity("abc","xyz");assert.equal(b.scoreBp,0);
 const c=lexicalSimilarity("čisté vklady","celkové vklady"),d=lexicalSimilarity("celkové vklady","čisté vklady");
 assert.equal(c.tokenSimilarityBp,3333);
 assert.equal(c.characterSimilarityBp,d.characterSimilarityBp);
 assert.ok(c.scoreBp>0&&c.scoreBp<10000);
});
test("audit inventories development rows only and produces reproducible risk diagnostics",()=>{
 const r=buildSemanticCorpusQuality();
 assert.equal(r.datasetSha256,"c6313cbf19134d74d4ddb6ed56f7c5d848b962cd3d669716f229373773bd1785");
 assert.equal(r.inventory.train,254);assert.equal(r.inventory.validation,72);
 assert.equal(r.inventory.classes,34);assert.equal(r.inventory.testRowsExcluded,72);
 assert.equal(r.inventory.trainPairs,32131);assert.equal(r.inventory.crossSplitPairs,18288);
 assert.equal(r.testAnalyzed,false);assert.equal(r.semanticConsistencyVerified,false);
 assert.equal(r.trainingApproved,false);
 assert.equal(r.classes.find(c=>c.id==="abstain").train,56);
 assert.ok(r.classes.filter(c=>c.id!=="abstain").every(c=>c.train===6&&c.validation===2&&c.trainFamilies===3));
 const rows=new Map(buildSemanticDiversityCorpus().map(x=>[x.id,x]));
 for(const [key,pairs] of Object.entries(r.similarity).filter(([k,v])=>Array.isArray(v)&&k!=="classPairs")){
  for(const p of pairs){
   assert.ok(p.scoreBp>=6000&&p.scoreBp<=10000);
   assert.equal(rows.get(p.right).split,"train");
   assert.equal(rows.get(p.left).split,key==="crossSplit"?"validation":"train");
   if(key==="crossLabelTrain")assert.notEqual(p.leftLabel,p.rightLabel);
   if(key==="sameLabelTrain")assert.equal(p.leftLabel,p.rightLabel);
  }
 }
 assert.equal(r.similarity.classPairs.reduce((sum,p)=>sum+p.count,0),r.similarity.crossLabelTrainCount);
 assert.deepEqual(buildSemanticCorpusQuality(),r);
});
test("review entries are development-only, ordered and bound to exact row hashes",()=>{
 const t=buildSemanticCorpusReviewTemplate(),r=buildSemanticCorpusQuality();
 assert.equal(t.developmentSha256,r.developmentSha256);
 assert.equal(t.entries.length,326);
 const rows=buildSemanticDiversityCorpus().filter(x=>x.split!=="test");
 assert.deepEqual(t.entries.map(e=>e.id),rows.map(x=>x.id));
 assert.deepEqual(inspectSemanticCorpusReview(t).counts,{pass:0,fail:0,pending:326});
 const all=structuredClone(t);for(const e of all.entries)e.status="pass";
 const result=inspectSemanticCorpusReview(all);
 assert.equal(result.allMarkedPass,true);
 assert.equal(result.trainingApproved,false);assert.equal(result.reviewerAuthenticated,false);assert.equal(result.independentReviewVerified,false);
 for(const mutate of [x=>x.entries.reverse(),x=>x.entries.pop(),x=>x.entries[0].rowSha256="bad",x=>x.entries[0].status="unknown",x=>x.entries[0].status="fail",x=>x.developmentSha256="bad"]){
   const bad=structuredClone(t);mutate(bad);assert.throws(()=>inspectSemanticCorpusReview(bad));
 }
 const fail=structuredClone(t);fail.entries[0].status="fail";fail.entries[0].note="Check intended operation";
 assert.deepEqual(inspectSemanticCorpusReview(fail).counts,{pass:0,fail:1,pending:325});
});
test("CLI exports only quality and review template with explicit research flag",()=>{
 const path="scripts/audit-ai-semantic-corpus.mjs";
 for(const [mode,expected] of [["quality",buildSemanticCorpusQuality()],["template",buildSemanticCorpusReviewTemplate()]]){
   const r=spawnSync(process.execPath,[path,mode,"--synthetic-research-only"],{encoding:"utf8"});
   assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),expected);
 }
 for(const args of [[],["quality"],["test","--synthetic-research-only"],["template","--approved"]]){
   const r=spawnSync(process.execPath,[path,...args],{encoding:"utf8"});assert.equal(r.status,2);assert.equal(r.stdout,"");
 }
});

test("CLI checks a local review without marking it approved",()=>{
 const dir=mkdtempSync(join(tmpdir(),"semantic-review-"));
 try{
   const file=join(dir,"review.json"),script="scripts/audit-ai-semantic-corpus.mjs";
   const t=buildSemanticCorpusReviewTemplate();
   writeFileSync(file,JSON.stringify(t));
   const run=()=>spawnSync(process.execPath,[script,"check","--synthetic-research-only",file],{encoding:"utf8"});
   const valid=run();assert.equal(valid.status,0,valid.stderr);
   assert.deepEqual(JSON.parse(valid.stdout),inspectSemanticCorpusReview(t));
   t.entries[0].rowSha256="bad";writeFileSync(file,JSON.stringify(t));
   const bad=run();assert.equal(bad.status,2);assert.equal(bad.stdout,"");
   writeFileSync(file," ".repeat(2_000_001));
   assert.equal(run().status,2);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
