import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {buildSemanticOperationCorpus,buildSemanticOperationManifest,normalizeSemanticQuestion} from "../scripts/export-ai-semantic-operation-corpus.mjs";
import {unifiedBenchmarkCases} from "../scripts/build-ai-unified-benchmark.mjs";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
import {runConversationBenchmark} from "../scripts/benchmark-ai-conversation.mjs";

test("234 synthetic rows cover all 33 operations and one abstention class in each split",()=>{
 const rows=buildSemanticOperationCorpus(),manifest=buildSemanticOperationManifest();
 const expected=new Set(unifiedBenchmarkCases().filter(c=>c.kind==="canonical"||c.kind==="derived").flatMap(c=>c.expected.ids));
 assert.equal(expected.size,33);
 assert.equal(rows.length,234);
 assert.equal(manifest.total,234);
 assert.equal(manifest.operationCount,33);
 assert.equal(manifest.classCount,34);
 assert.equal(manifest.syntheticOnly,true);
 assert.equal(manifest.trainingApproved,false);
 assert.equal(manifest.independentReview,false);
 assert.equal(manifest.semanticPlanComplete,false);
 assert.equal(manifest.deployable,false);
 for(const [split,total,reject] of [["train",90,24],["validation",72,6],["test",72,6]]){
   const subset=rows.filter(r=>r.split===split);
   assert.equal(subset.length,total);
   assert.equal(subset.filter(r=>r.target.kind==="abstain").length,reject);
   for(const id of expected)assert.equal(subset.filter(r=>r.target.operation===id).length,2,id);
   assert.equal(manifest.splits[split].operationCandidates,66);
   assert.equal(manifest.splits[split].abstentions,reject);
 }
});
test("unique normalized text, split-local families, and stable reproducible hashes",()=>{
 const rows=buildSemanticOperationCorpus(),seen=new Set(),families=new Map();
 for(const r of rows){
   assert.deepEqual(Object.keys(r).sort(),["family","id","question","split","target"]);
   assert.deepEqual(Object.keys(r.target).sort(),["kind","operation","scope"]);
   const key=normalizeSemanticQuestion(r.question);
   assert.ok(key&&!seen.has(key),r.id);seen.add(key);
   assert.ok(!families.has(r.family)||families.get(r.family)===r.split);
   families.set(r.family,r.split);
   if(r.target.kind==="abstain")assert.deepEqual(r.target,{kind:"abstain",operation:null,scope:null});
   else assert.ok(["budget","portfolio","position","goal"].includes(r.target.scope));
 }
 assert.equal(families.size,111);
 assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
 assert.deepEqual(buildSemanticOperationCorpus(),rows);
 assert.deepEqual(buildSemanticOperationManifest(),buildSemanticOperationManifest());
 assert.match(buildSemanticOperationManifest().datasetSha256,/^[a-f0-9]{64}$/);
 rows[0].question="mutation";
 assert.notEqual(buildSemanticOperationCorpus()[0].question,"mutation");
});
test("explicit research-only export produces exact JSONL and refuses unspecified or extra arguments",()=>{
 const script="scripts/export-ai-semantic-operation-corpus.mjs";
 for(const mode of ["train","validation","test","manifest"]){
   const r=spawnSync(process.execPath,[script,mode,"--synthetic-research-only"],{encoding:"utf8"});
   assert.equal(r.status,0,r.stderr);
   if(mode==="manifest")assert.deepEqual(JSON.parse(r.stdout),buildSemanticOperationManifest());
   else assert.deepEqual(r.stdout.trim().split("\n").map(line=>JSON.parse(line)),buildSemanticOperationCorpus().filter(x=>x.split===mode));
 }
 for(const args of [[],["train"],["train","--approved"],["all","--synthetic-research-only"],["train","--synthetic-research-only","extra"]]){
   const r=spawnSync(process.execPath,[script,...args],{encoding:"utf8"});
   assert.equal(r.status,2);
   assert.equal(r.stdout,"");
 }
});
test("frozen numerical and multi-turn evaluations remain evaluation-only and pass unchanged",()=>{
 const r=runUnifiedChallenge();
 assert.equal(r.fixtureSha256,"71555f9723e89543945f4ac7825f16e30ffd780b34da30598d00694292ddd3b0");
 for(const [suite,count] of [["original",68],["challenge",40],["stress",48],["unified",57]]){
   assert.equal(r.prior[suite].passed,count);assert.equal(r.prior[suite].critical,0);
 }
 assert.equal(r.total.passed,40);assert.equal(r.total.critical,0);
 assert.deepEqual(runConversationBenchmark().total,{conversations:7,conversationsPassed:7,turns:25,passed:25,critical:0});
});
