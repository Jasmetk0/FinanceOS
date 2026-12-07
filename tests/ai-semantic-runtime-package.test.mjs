import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {gzipSync,gunzipSync} from "node:zlib";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {exportSemanticRuntimePackage} from "../scripts/export-ai-semantic-runtime-package.mjs";
import {readSemanticRuntimePackage} from "../scripts/load-ai-semantic-runtime-package.mjs";
import {loadSemanticRuntimePackage,semanticRuntimeHeader,MAX_COMPRESSED_BYTES,MAX_JSON_BYTES} from "../training/semantic-runtime-package.mjs";
import {createLockedSemanticCandidates,scoreLockedSemanticPredictions} from "../scripts/verify-ai-semantic-evaluation-lock.mjs";
import {buildSemanticDiversityCorpus} from "../scripts/export-ai-semantic-diversity-corpus.mjs";
test("runtime rejects malformed, oversized, missing-member and altered-header packages",()=>{
 for(const bad of [null,Buffer.alloc(0),Buffer.from("not gzip"),Buffer.alloc(MAX_COMPRESSED_BYTES+1),gzipSync(Buffer.from("{}")),
    gzipSync(Buffer.from(JSON.stringify({header:semanticRuntimeHeader(),members:[]}))),
    gzipSync(Buffer.from(JSON.stringify({header:{...semanticRuntimeHeader(),deployable:true},members:[]})))]){
   assert.throws(()=>loadSemanticRuntimePackage(bad));
 }
 const dir=mkdtempSync(join(tmpdir(),"semantic-runtime-invalid-"));
 try{
   assert.throws(()=>readSemanticRuntimePackage(dir));
   const file=join(dir,"bad.gz");writeFileSync(file,"bad");assert.throws(()=>readSemanticRuntimePackage(file));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("actual locked package roundtrip preserves every validation ranking without fitting during load",()=>{
 const {compressed,metadata}=exportSemanticRuntimePackage();
 assert.equal(metadata.members,8);assert.equal(metadata.trainingRows,254);assert.equal(metadata.testEvaluated,false);
 assert.ok(metadata.jsonBytes<=MAX_JSON_BYTES&&metadata.compressedBytes<=MAX_COMPRESSED_BYTES);
 const dir=mkdtempSync(join(tmpdir(),"semantic-runtime-"));
 try{
   const file=join(dir,"runtime.json.gz");writeFileSync(file,compressed);
   const runtime=readSemanticRuntimePackage(file),original=createLockedSemanticCandidates();
   assert.equal(runtime.metadata.compressedSha256,metadata.compressedSha256);
   assert.equal(runtime.metadata.modelIdentitiesVerified,true);assert.equal(runtime.metadata.retrainingPerformed,false);
   assert.equal(runtime.metadata.deployable,false);assert.equal(runtime.metadata.executionAuthorized,false);
   const validation=buildSemanticDiversityCorpus().filter(r=>r.split==="validation");
   for(const r of validation){
     assert.deepEqual(runtime.reference(r.question),original.reference(r.question),r.id);
     assert.deepEqual(runtime.conservative(r.question),original.conservative(r.question),r.id);
   }
   assert.deepEqual(runtime.reference("999999999"),original.reference("999999999"));
   assert.deepEqual(runtime.conservative("999999999"),original.conservative("999999999"));
   const a=scoreLockedSemanticPredictions(validation,runtime.reference,"validation");
   const b=scoreLockedSemanticPredictions(validation,runtime.conservative,"validation");
   assert.equal(a.correct,58);assert.equal(a.unsupportedAccepted,0);
   assert.equal(b.correctAccepted,40);assert.equal(b.accepted,42);assert.equal(b.unsupportedAccepted,0);
   // Mutate one pinned learned weight, not merely the transport checksum.
   const altered=JSON.parse(gunzipSync(compressed,{maxOutputLength:MAX_JSON_BYTES}).toString("utf8"));
   altered.members[0].model.w1[0]+=1;
   assert.throws(()=>loadSemanticRuntimePackage(gzipSync(Buffer.from(JSON.stringify(altered)),{level:3})),/Runtime member identity mismatch/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("standalone CLIs require explicit research flags",()=>{
 for(const script of ["scripts/export-ai-semantic-runtime-package.mjs","scripts/load-ai-semantic-runtime-package.mjs"]){
   for(const args of [[],["--test"],["--synthetic-research-only"]]){
     const r=spawnSync(process.execPath,[script,...args],{encoding:"utf8"});
     assert.equal(r.status,2);assert.equal(r.stdout,"");
   }
 }
});
