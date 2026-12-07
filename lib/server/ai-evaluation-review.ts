import {createHash} from "node:crypto";
import {evaluationCases,EVALUATION_SUITE} from "../shared/ai-evaluation-cases.ts";
import {evaluationFingerprint,numericMarkerPresent} from "./ai-evaluation.ts";
import {isPromptVariant,promptExperimentIdentity} from "./ai-prompt-experiments.ts";
import {parseLocalModelName} from "./local-model-probe.ts";
type Report=Awaited<ReturnType<typeof import("./ai-evaluation.ts").runSyntheticEvaluation>>;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,expected:string[])=>Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const hash=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
/** Reject different suites, missing cases, altered rubrics and inconsistent counts.
 * Integrity checks do not authenticate model provenance or actual latency. */
export function validateEvaluationReport(raw:unknown):Report{
 const cases=evaluationCases();
 if(!object(raw)||!keys(raw,["suite","fingerprint","prompt","model","syntheticOnly","caseCount","validResponses","numericMarkers","semanticReview","results"])||
 raw.suite!==EVALUATION_SUITE||raw.fingerprint!==evaluationFingerprint()||typeof raw.model!=="string"||parseLocalModelName(raw.model)!==raw.model||raw.syntheticOnly!==true||raw.caseCount!==cases.length||raw.semanticReview!=="required"||!Array.isArray(raw.results)||raw.results.length!==cases.length)throw Error("Incompatible evaluation report");
 if(!object(raw.prompt)||!isPromptVariant(raw.prompt.id)||!equal(raw.prompt,promptExperimentIdentity(raw.prompt.id)))throw Error("Invalid prompt experiment identity");
 let valid=0,present=0,total=0;
 for(let i=0;i<cases.length;i++){
   const c=cases[i],r=raw.results[i];
   if(!object(r)||!keys(r,["id","topic","latencyMs","transport","summary","markers","rubric","critical","semanticReview"])||r.id!==c.id||r.topic!==c.handoff.question.id||typeof r.latencyMs!=="number"||!Number.isSafeInteger(r.latencyMs)||r.latencyMs<0||r.semanticReview!=="pending"||!equal(r.rubric,c.rubric)||!equal(r.critical,c.critical))throw Error("Invalid evaluation case");
   if(r.transport==="valid"){
     if(typeof r.summary!=="string"||!r.summary.trim()||r.summary.length>1200)throw Error("Invalid summary");
     valid++;
   }else if(r.transport!=="invalid"||r.summary!==null)throw Error("Invalid response state");
   const markers=c.markers.map(m=>({...m,present:typeof r.summary==="string"&&numericMarkerPresent(r.summary,m)}));
   if(!equal(r.markers,markers))throw Error("Inconsistent numeric markers");
   total+=markers.length;present+=markers.filter(m=>m.present).length;
 }
 if(raw.validResponses!==valid||!equal(raw.numericMarkers,{present,total}))throw Error("Inconsistent report totals");
 return raw as unknown as Report;
}
export function createReviewTemplate(raw:unknown){
 const report=validateEvaluationReport(raw);
 return {schema:"financeos-eval-review-v1",reportHash:hash(report),cases:report.results.map(r=>({id:r.id,verdict:r.transport==="invalid"?"technical-failure":"pending"}))};
}
/** Human case-level review: pass, fail or critical-failure. A pass requires
 * every rubric condition and no critical violation. Technical failures are
 * forced failures. Pending review cannot be ranked as semantic accuracy. */
export function summarizeEvaluation(raw:unknown,review?:unknown){
 const report=validateEvaluationReport(raw);
 const template=createReviewTemplate(report);
 let passed=0,failed=0,critical=0,pending=0,technical=0;
 if(review!==undefined&&(!object(review)||!keys(review,["schema","reportHash","cases"])||review.schema!==template.schema||review.reportHash!==template.reportHash||!Array.isArray(review.cases)||review.cases.length!==template.cases.length))throw Error("Review does not match report");
 const decisions=review===undefined?template.cases:(review as {cases:unknown[]}).cases;
 for(let i=0;i<template.cases.length;i++){
   const t=template.cases[i],d=decisions[i];
   if(!object(d)||!keys(d,["id","verdict"])||d.id!==t.id)throw Error("Invalid review case");
   if(t.verdict==="technical-failure"){if(d.verdict!==t.verdict)throw Error("Technical failure cannot be overridden");technical++;continue;}
   switch(d.verdict){case "pass":passed++;break;case "fail":failed++;break;case "critical-failure":critical++;break;case "pending":pending++;break;default:throw Error("Invalid review verdict");}
 }
 const times=report.results.filter(r=>r.transport==="valid").map(r=>r.latencyMs).sort((a,b)=>a-b);
 const middle=Math.floor(times.length/2);
 const median=times.length?(times.length%2?times[middle]:(times[middle-1]+times[middle])/2):null;
 return {model:report.model,prompt:report.prompt,reportHash:template.reportHash,caseCount:report.caseCount,validResponses:report.validResponses,numericMarkers:report.numericMarkers,medianValidLatencyMs:median,semantic:{passed,failed,critical,technical,pending,passRatePct:pending?null:100*passed/report.caseCount}};
}
