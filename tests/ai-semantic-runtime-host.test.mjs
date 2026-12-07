import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {exportSemanticRuntimePackage} from "../scripts/export-ai-semantic-runtime-package.mjs";
import {createLocalSemanticRuntimeHost} from "../scripts/local-ai-semantic-runtime-host.mjs";
import {createResearchSemanticAdvisorySession} from "../scripts/research-ai-semantic-advisory-session.mjs";
import {advisoryChallengeCases,advisoryEvidenceCases,REFERENCE_DATE as date} from "../scripts/build-ai-semantic-advisory-challenge.mjs";
import {summarizeLatency} from "../scripts/benchmark-ai-semantic-runtime.mjs";
test("latency summary uses nearest-rank percentiles and rejects invalid samples",()=>{
 assert.deepEqual(summarizeLatency([4,1,3,2]),{count:4,minMs:1,medianMs:2,p95Ms:4,maxMs:4,meanMs:2.5});
 for(const bad of [[],[NaN],[-1],[Infinity]])assert.throws(()=>summarizeLatency(bad));
});
test("loaded host shares weights without sharing conversation state and preserves all 58 challenge outcomes",()=>{
 const dir=mkdtempSync(join(tmpdir(),"semantic-host-"));
 try{
   const path=join(dir,"runtime.json.gz");
   assert.throws(()=>createLocalSemanticRuntimeHost(path));
   writeFileSync(path,"invalid");assert.throws(()=>createLocalSemanticRuntimeHost(path));
   const {compressed,metadata}=exportSemanticRuntimePackage();
   writeFileSync(path,compressed);
   const host=createLocalSemanticRuntimeHost(path);
   assert.equal(host.metadata.compressedSha256,metadata.compressedSha256);
   assert.equal(host.metadata.retrainingPerformed,false);
   assert.equal(host.metadata.modelIdentitiesVerified,true);
   assert.equal(host.metadata.deployable,false);
   // Once loaded, even deletion of the file cannot force a new load or fit.
   rmSync(path);
   const a=host.createSession(),b=host.createSession(),original=createResearchSemanticAdvisorySession();
   for(const c of advisoryChallengeCases()){
     a.reset();original.reset();
     assert.deepEqual(a.suggest(c.question,date),original.suggest(c.question,date),c.id);
     assert.deepEqual(a.snapshot(),original.snapshot(),c.id);
     const p=a.plan(c.question,date),q=original.plan(c.question,date);
     assert.deepEqual(p,q,c.id);
     assert.deepEqual(a.submit(c.question,date,p.revision,null),original.submit(c.question,date,q.revision,null),c.id);
   }
   for(const c of advisoryEvidenceCases()){
     a.reset();original.reset();
     const p=a.plan(c.question,date),q=original.plan(c.question,date);
     assert.deepEqual(a.suggest(c.question,date),original.suggest(c.question,date),c.id);
     const t=a.submit(c.question,date,p.revision,c.input);
     assert.deepEqual(t,original.submit(c.question,date,q.revision,c.input),c.id);
     assert.equal(t.status,c.expectedStatus,c.id);
   }
   assert.equal(b.snapshot().revision,0);assert.equal(b.snapshot().anchor,null);
   const c=advisoryEvidenceCases()[1];
   const p=a.plan(c.question,date);
   a.submit(c.question,date,p.revision,c.input);
   assert.notEqual(a.snapshot().anchor,null);
   assert.equal(b.snapshot().anchor,null);
   assert.equal(b.plan("A čisté vklady?",date).proposal.status,"clarify");
   const before=a.snapshot();b.reset();assert.deepEqual(a.snapshot(),before);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("performance CLI requires an explicit research-only invocation",()=>{
 for(const args of [[],["--test"],["--synthetic-research-only"],["--synthetic-research-only","a.gz","extra"]]){
   const r=spawnSync(process.execPath,["scripts/benchmark-ai-semantic-runtime.mjs",...args],{encoding:"utf8"});
   assert.equal(r.status,2);assert.equal(r.stdout,"");
 }
});
