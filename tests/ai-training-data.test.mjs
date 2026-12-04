import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {buildTrainingDataset,trainingExamples,TRAINING_TOPICS} from "../lib/server/ai-training-data.ts";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {analyzeApprovedQuestion,approvedQuestionPrompt} from "../lib/server/local-model-probe.ts";
const hash=s=>createHash("sha256").update(s).digest("hex");
const lines=s=>s.trimEnd().split("\n").map(JSON.parse);
test("deterministic 48/12 seed split with unique prompts and evidence, no exact benchmark overlap",()=>{
 const d=buildTrainingDataset(),e=trainingExamples();
 assert.deepEqual(buildTrainingDataset(),d);
 assert.equal(e.length,60);assert.equal(d.manifest.train.count,48);assert.equal(d.manifest.validation.count,12);
 assert.equal(d.manifest.train.sha256,hash(d.train));assert.equal(d.manifest.validation.sha256,hash(d.validation));
 for(const topic of TRAINING_TOPICS){
   assert.equal(e.filter(x=>x.topic===topic&&x.split==="train").length,8);
   assert.equal(e.filter(x=>x.topic===topic&&x.split==="validation").length,2);
 }
 const all=[...lines(d.train),...lines(d.validation)],prompts=all.map(x=>x.messages[0].content);
 assert.equal(new Set(prompts).size,60);
 const evaluation=new Set(evaluationCases().map(c=>approvedQuestionPrompt(c.handoff).prompt));
 assert.ok(prompts.every(p=>!evaluation.has(p)));
 assert.ok(!JSON.stringify(all).includes("1996-09-10"));
 assert.ok(e.every(x=>x.handoff.conversation===undefined&&x.handoff.preferences===undefined));
});
test("JSONL rows use exact production user prompt and strict structured assistant answer",async()=>{
 const d=buildTrainingDataset(),e=trainingExamples().filter(x=>x.split==="train"),rows=lines(d.train);
 for(let i=0;i<rows.length;i++){
   const {messages}=rows[i],c=e[i];
   assert.deepEqual(messages.map(x=>x.role),["user","assistant"]);
   const answer=JSON.parse(messages[1].content);
   assert.deepEqual(Object.keys(answer),["summary","evidenceIds"]);
   assert.deepEqual(answer.evidenceIds,c.handoff.evidence.map(x=>x.id));
   assert.equal(messages[0].content,approvedQuestionPrompt(c.handoff).prompt);
 }
 const c=e[0],row=rows[0];let seen=0;
 const actual=await analyzeApprovedQuestion("synthetic:1",c.handoff,async(url,init)=>{
   seen++;assert.equal(JSON.parse(init.body).messages[0].content,row.messages[0].content);
   return Response.json({model:"synthetic:1",done:true,done_reason:"stop",message:{role:"assistant",content:row.messages[1].content}});
 });
 assert.equal(seen,1);assert.equal(actual.summary,c.summary);
});
test("explicit CLI export emits only selected split and rejects unrecognized arguments",()=>{
 const script="scripts/export-ai-training-data.mjs",d=buildTrainingDataset();
 for(const split of ["train","validation","manifest"]){
   const out=spawnSync(process.execPath,[script,split,"--synthetic-only"],{encoding:"utf8",maxBuffer:2*1024*1024});
   assert.equal(out.status,0,out.stderr);
   if(split==="manifest")assert.deepEqual(JSON.parse(out.stdout),d.manifest);else assert.equal(out.stdout,d[split]);
 }
 for(const args of [[],["train"],["private","--synthetic-only"],["train","--synthetic-only","extra"]]){
   const out=spawnSync(process.execPath,[script,...args],{encoding:"utf8"});assert.equal(out.status,2);assert.equal(out.stdout,"");
 }
});
