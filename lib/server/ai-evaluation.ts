import {createHash} from "node:crypto";
import {experimentalFetcher,promptExperimentIdentity,type PromptVariant} from "./ai-prompt-experiments.ts";
import {analyzeApprovedQuestion,parseLocalModelName} from "./local-model-probe.ts";
import {evaluationCases,EVALUATION_SUITE,type EvaluationCase} from "../shared/ai-evaluation-cases.ts";
/** Presence checks only: no semantic scoring, no inferred correct answer.
 * A contradictory answer can contain every expected numeric token. */
export function numericMarkerPresent(summary:string,marker:EvaluationCase["markers"][number]){
 const normalized=summary.replace(/\u2212/g,"-");
 const tokens=normalized.matchAll(/(?<![\d.,+\-])([+-]?(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[,.]\d+)?)\s*(Kč|CZK|%)(?![\p{L}\d])/giu);
 for(const m of tokens){
   const unit=m[2]==="%"?"percent":"CZK";
   const value=Number(m[1].replace(/[ \u00a0\u202f]/g,"").replace(",","."));
   if(unit===marker.unit&&Math.abs(value-marker.value)<=0.000001)return true;
 }
 return false;
}
export function evaluationFingerprint(){return createHash("sha256").update(JSON.stringify(evaluationCases())).digest("hex");}
export async function evaluateSyntheticCase(model:string,c:EvaluationCase,fetcher:typeof fetch=fetch,signal?:AbortSignal,variant:PromptVariant="baseline"){
 if(parseLocalModelName(model)!==model)throw Error("Invalid local model");
 const transport=experimentalFetcher(variant,fetcher);
 if(signal?.aborted)throw Error("Evaluation cancelled");
 const started=performance.now();
 try{
   const answer=await analyzeApprovedQuestion(model,c.handoff,transport,signal);
   if(signal?.aborted)throw Error("Evaluation cancelled");
   return {id:c.id,topic:c.handoff.question.id,latencyMs:Math.round(performance.now()-started),transport:"valid" as const,summary:answer.summary,
     markers:c.markers.map(m=>({...m,present:numericMarkerPresent(answer.summary,m)})),rubric:c.rubric,critical:c.critical,semanticReview:"pending" as const};
 }catch{
   if(signal?.aborted)throw Error("Evaluation cancelled");
   return {id:c.id,topic:c.handoff.question.id,latencyMs:Math.round(performance.now()-started),transport:"invalid" as const,summary:null,
     markers:c.markers.map(m=>({...m,present:false})),rubric:c.rubric,critical:c.critical,semanticReview:"pending" as const};
 }
}
export async function runSyntheticEvaluation(model:string,fetcher:typeof fetch=fetch,signal?:AbortSignal,variant:PromptVariant="baseline"){
 if(parseLocalModelName(model)!==model)throw Error("Invalid local model");
 const results=[];
 for(const c of evaluationCases())results.push(await evaluateSyntheticCase(model,c,fetcher,signal,variant));
 return assembleEvaluationReport(model,variant,results);
}
export function assembleEvaluationReport(model:string,variant:PromptVariant,results:Awaited<ReturnType<typeof evaluateSyntheticCase>>[]){
 const prompt=promptExperimentIdentity(variant);
 const markers=results.flatMap(r=>r.markers);
 return {suite:EVALUATION_SUITE,fingerprint:evaluationFingerprint(),prompt,model,syntheticOnly:true,caseCount:results.length,validResponses:results.filter(r=>r.transport==="valid").length,
   numericMarkers:{present:markers.filter(m=>m.present).length,total:markers.length},semanticReview:"required" as const,results};
}
