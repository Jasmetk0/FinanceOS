import {createHash} from "node:crypto";
import {buildTrainingDataset,trainingExamples,TRAINING_TOPICS,normalizeTrainingQuestion} from "./ai-training-data.ts";
import {approvedQuestionPrompt} from "./local-model-probe.ts";
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const normalize=normalizeTrainingQuestion;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,expected:string[])=>Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
export const TRAINING_REVIEW_SCHEMA="financeos-training-review-v1";
/** Deterministic corpus inspection. Lengths are characters, not tokens.
 * Repeated question shapes are lexical signals, not semantic similarity. */
export function trainingQuality(){
 const {manifest}=buildTrainingDataset();
 const examples=trainingExamples();
 const rows=examples.map(e=>({
   id:e.id,split:e.split,topic:e.topic,boundary:e.boundary,family:e.family,
   question:e.handoff.customQuestion??e.handoff.question.text,
   evidence:e.handoff.evidence,summary:e.summary,markers:e.markers,requiredPhrases:e.requiredPhrases,
   inputChars:approvedQuestionPrompt(e.handoff).prompt.length,
   outputChars:JSON.stringify({summary:e.summary,evidenceIds:e.handoff.evidence.map(f=>f.id)}).length,
   exampleHash:hash(e)
 }));
 const datasetHash=hash({manifest,examples:rows.map(r=>({id:r.id,hash:r.exampleHash}))});
 const topics=TRAINING_TOPICS.map(topic=>{
   const selected=rows.filter(r=>r.topic===topic),train=selected.filter(r=>r.split==="train"),validation=selected.filter(r=>r.split==="validation");
   const trainShapes=new Set(train.map(r=>normalize(r.question)));
   const validationShapes=new Set(validation.map(r=>normalize(r.question)));
   return {topic,train:train.length,validation:validation.length,boundary:selected.filter(r=>r.boundary).length,
     uniqueQuestionShapes:new Set(selected.map(r=>normalize(r.question))).size,
     trainFamilies:new Set(train.map(r=>r.family)).size,validationFamilies:new Set(validation.map(r=>r.family)).size,
     validationRowsWithTrainQuestionShape:validation.filter(r=>trainShapes.has(normalize(r.question))).length,
     sharedQuestionShapes:[...validationShapes].filter(s=>trainShapes.has(s)).length,
     evidenceStates:{observed:selected.flatMap(r=>r.evidence).filter(f=>f.status==="observed").length,attention:selected.flatMap(r=>r.evidence).filter(f=>f.status==="attention").length,unavailable:selected.flatMap(r=>r.evidence).filter(f=>f.status==="unavailable").length}};
 });
 const lengths=(values:number[])=>({min:Math.min(...values),max:Math.max(...values),mean:Math.round(values.reduce((a,b)=>a+b,0)/values.length)});
 return {schema:"financeos-training-quality-v1",datasetHash,manifest,topics,
   inputChars:lengths(rows.map(r=>r.inputChars)),outputChars:lengths(rows.map(r=>r.outputChars)),
   validationRowsWithTrainQuestionShape:topics.reduce((n,t)=>n+t.validationRowsWithTrainQuestionShape,0),
   rows,limitations:["Automated numeric and phrase checks are lexical, not semantic approval.","Question-shape overlap does not establish semantic independence.","Character counts are not tokenizer measurements.","No independent reviewer identity or training outcome is authenticated."]};
}
export function trainingReviewTemplate(){
 const q=trainingQuality();
 return {schema:TRAINING_REVIEW_SCHEMA,datasetHash:q.datasetHash,cases:q.rows.map(r=>({id:r.id,exampleHash:r.exampleHash,verdict:"pending",note:""}))};
}
/** A reviewer must explicitly pass every exact example. No automatic
 * pass, no silent filtering and no claim of authenticated human review. */
export function summarizeTrainingReview(raw:unknown){
 const template=trainingReviewTemplate();
 if(!record(raw)||!keys(raw,["schema","datasetHash","cases"])||raw.schema!==template.schema||raw.datasetHash!==template.datasetHash||!Array.isArray(raw.cases)||raw.cases.length!==template.cases.length)throw Error("Review does not match current dataset");
 let passed=0,failed=0,pending=0;
 for(let i=0;i<template.cases.length;i++){
   const expected=template.cases[i],c=raw.cases[i];
   if(!record(c)||!keys(c,["id","exampleHash","verdict","note"])||c.id!==expected.id||c.exampleHash!==expected.exampleHash||typeof c.note!=="string"||c.note.length>500||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(c.note))throw Error("Invalid review case");
   switch(c.verdict){
     case "pass":passed++;break;
     case "fail":if(!c.note.trim())throw Error("Failed example requires note");failed++;break;
     case "pending":pending++;break;
     default:throw Error("Invalid review verdict");
   }
 }
 return {datasetHash:template.datasetHash,passed,failed,pending,allExamplesMarkedPass:failed===0&&pending===0,reviewAuthenticity:"unverified" as const};
}
export function reviewedTrainingExport(raw:unknown,split:"train"|"validation"){
 if(split!=="train"&&split!=="validation")throw Error("Invalid split");
 const summary=summarizeTrainingReview(raw);
 if(!summary.allExamplesMarkedPass)throw Error("Every example must be explicitly marked pass");
 return buildTrainingDataset()[split];
}

/** Canonical semantic review identity: formatting and object key order are irrelevant,
 * but ordered examples, verdicts and exact notes are bound. No reviewer authentication. */
export function trainingReviewIdentity(raw:unknown){
 const summary=summarizeTrainingReview(raw);
 const r=raw as ReturnType<typeof trainingReviewTemplate>;
 const reviewHash=hash({schema:r.schema,datasetHash:r.datasetHash,cases:r.cases.map(c=>({id:c.id,exampleHash:c.exampleHash,verdict:c.verdict,note:c.note}))});
 return {...summary,reviewHash};
}
/** A single validated in-memory review supplies both immutable corpus splits. */
export function reviewedTrainingSnapshot(raw:unknown){
 const review=trainingReviewIdentity(raw);
 if(!review.allExamplesMarkedPass)throw Error("Every example must be explicitly marked pass");
 const {manifest,train,validation}=buildTrainingDataset();
 return {schema:"financeos-reviewed-training-snapshot-v1",manifest,review,train,validation};
}
