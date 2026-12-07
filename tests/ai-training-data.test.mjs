import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {buildTrainingDataset,trainingExamples,TRAINING_TOPICS,normalizeTrainingQuestion,TARGETED_TRAINING_TOPICS} from "../lib/server/ai-training-data.ts";
import {CHAT_ANALYSIS_QUESTIONS} from "../lib/shared/local-analysis.ts";
import {evaluationCases} from "../lib/shared/ai-evaluation-cases.ts";
import {analyzeApprovedQuestion,approvedQuestionPrompt} from "../lib/server/local-model-probe.ts";
const hash=s=>createHash("sha256").update(s).digest("hex");
const lines=s=>s.trimEnd().split("\n").map(JSON.parse);
test("deterministic 128/28 expanded split with unique prompts and evidence, no exact benchmark overlap",()=>{
 const d=buildTrainingDataset(),e=trainingExamples();
 assert.deepEqual(buildTrainingDataset(),d);
 assert.equal(e.length,156);assert.equal(d.manifest.train.count,128);assert.equal(d.manifest.validation.count,28);
 assert.deepEqual(new Set(TRAINING_TOPICS),new Set(CHAT_ANALYSIS_QUESTIONS.map(q=>q.id)));
 assert.deepEqual(d.manifest.boundaryExamples,{train:4,validation:2});
 assert.deepEqual(d.manifest.familyCounts,{train:22,validation:15});
 assert.equal(d.manifest.train.sha256,hash(d.train));assert.equal(d.manifest.validation.sha256,hash(d.validation));
 for(const topic of TRAINING_TOPICS){
   assert.equal(e.filter(x=>x.topic===topic&&x.split==="train"&&!x.boundary).length,TARGETED_TRAINING_TOPICS.includes(topic)?12:8);
   assert.equal(e.filter(x=>x.topic===topic&&x.split==="validation"&&!x.boundary).length,2);
 }
 const all=[...lines(d.train),...lines(d.validation)],prompts=all.map(x=>x.messages[0].content);
 assert.equal(new Set(prompts).size,156);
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

test("boundary examples and qualitative answers teach explicit abstention, with no claim of semantic verification",()=>{
 const examples=trainingExamples(),boundary=examples.filter(e=>e.boundary);
 assert.equal(boundary.length,6);
 assert.ok(boundary.every(e=>e.requiredPhrases.length>=2&&e.requiredPhrases.every(p=>e.summary.includes(p))));
 assert.ok(examples.filter(e=>!e.markers.length).every(e=>e.requiredPhrases.length>0));
 for(const topic of TRAINING_TOPICS)assert.ok(new Set(examples.filter(e=>e.topic===topic&&!e.boundary).map(e=>e.handoff.customQuestion)).size>=2,topic);
 assert.ok(boundary.find(e=>e.topic==="position").handoff.evidence.every(f=>f.status==="unavailable"));
 assert.ok(boundary.find(e=>e.topic==="goal-optimization").handoff.evidence.every(f=>f.status==="unavailable"));
});

test("holdout families and normalized questions never occur in both splits",()=>{
 const examples=trainingExamples(),train=examples.filter(e=>e.split==="train"),validation=examples.filter(e=>e.split==="validation");
 const families=new Set(train.map(e=>e.family));
 const shapes=new Set(train.map(e=>normalizeTrainingQuestion(e.handoff.customQuestion)));
 assert.ok(validation.every(e=>!families.has(e.family)&&!shapes.has(normalizeTrainingQuestion(e.handoff.customQuestion))));
 for(const topic of TRAINING_TOPICS)assert.equal(new Set(validation.filter(e=>e.topic===topic&&!e.boundary).map(e=>e.family)).size,1);
});

test("targeted families are authored training only, not diagnostics or evaluation reuse",()=>{
 const examples=trainingExamples(),targeted=examples.filter(e=>Number(e.id.split("-").at(-1))>=41);
 assert.equal(targeted.length,20);
 assert.ok(targeted.every(e=>e.split==="train"&&!e.boundary&&e.requiredPhrases.length>=2));
 assert.deepEqual(new Set(targeted.map(e=>e.topic)),new Set(TARGETED_TRAINING_TOPICS));
 assert.equal(new Set(targeted.map(e=>e.family)).size,5);
 assert.equal(examples.filter(e=>e.split==="validation").length,28);
 assert.ok(targeted.filter(e=>e.topic==="position").every(e=>e.handoff.evidence.every(f=>f.status==="attention")));
 assert.ok(targeted.filter(e=>e.topic==="goal").every(e=>e.handoff.evidence.find(f=>f.id==="goal-capital").status==="attention"));
});
