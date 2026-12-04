import {createHash} from "node:crypto";
import {evaluationCases,EVALUATION_SUITE,type EvaluationCase} from "../shared/ai-evaluation-cases.ts";
import {holdoutCases} from "../shared/ai-holdout-cases.ts";
import {holdoutPromptBatch} from "./ai-holdout.ts";
import {approvedQuestionPrompt} from "./local-model-probe.ts";
import {parseApprovedModelResponse} from "../shared/local-analysis.ts";
import {assembleEvaluationReport,evaluationFingerprint,numericMarkerPresent} from "./ai-evaluation.ts";
import {prepareStudioBundle} from "./ai-evaluation-studio.ts";
import {parseTrainingResult} from "../shared/ai-training-results.ts";
export const ADAPTER_RUNTIME_SCHEMA="financeos-peft-paired-evaluation-v2";
export const RUNTIME_MODELS={base:"financeos-peft-base:local",adapter:"financeos-peft-adapter:local"} as const;
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,k:string[])=>Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
export function adapterRuntimePrompts(){
 return {suite:EVALUATION_SUITE,fingerprint:evaluationFingerprint(),cases:evaluationCases().map(c=>({id:c.id,prompt:approvedQuestionPrompt(c.handoff).prompt}))};
}
export function checkAdapterRuntimeTraining(raw:unknown){
 const result=parseTrainingResult(raw);
 if(result.kind!=="reviewed"||result.options.method!=="lora"||!rec(raw)||typeof raw.adapterConfigSha256!=="string"||!/^[a-f0-9]{64}$/.test(raw.adapterConfigSha256))throw Error("Expected config-bound LoRA training report");
 return {trainingReportHash:createHash("sha256").update(JSON.stringify(raw)).digest("hex"),baseIdentity:createHash("sha256").update(JSON.stringify(result.baseFiles)).digest("hex"),adapterSha256:result.adapterSha256,adapterConfigSha256:raw.adapterConfigSha256,datasetHash:result.datasetHash,baseModelType:result.baseModelType,contextLimit:result.contextLimit,rank:result.options.rank};
}
/** Canonical review artifacts from fixed case IDs only. HF greedy output is
 * not Ollama constrained decoding. Do not assign an Ollama digest. */
function parseRuntimeBatch(raw:unknown,cases:EvaluationCase[],fingerprint:string){
 if(!rec(raw)||!keys(raw,["fingerprint","base","adapter"])||raw.fingerprint!==fingerprint)throw Error("Invalid runtime result batch");
 const make=(mode:keyof typeof RUNTIME_MODELS)=>{
   const rows=raw[mode],model=RUNTIME_MODELS[mode];
   if(!Array.isArray(rows)||rows.length!==cases.length)throw Error("Incomplete runtime batch");
   const results=cases.map((c,i)=>{
     const r=rows[i];
     if(!rec(r)||!keys(r,["id","latencyMs","stopped","content"])||r.id!==c.id||typeof r.latencyMs!=="number"||!Number.isSafeInteger(r.latencyMs)||r.latencyMs<0||
       typeof r.stopped!=="boolean"||typeof r.content!=="string"||r.content.length>65536)throw Error("Invalid runtime row");
     let summary:string|null=null;
     if(r.stopped&&r.content.length<=4096){
       try{
         const content:unknown=JSON.parse(r.content);
         if(!rec(content)||!keys(content,["summary","evidenceIds"]))throw Error("Invalid generated JSON");
         summary=parseApprovedModelResponse({...content,schema:"financeos-approved-model-analysis-v1",model},model,c.handoff.evidence.map(e=>e.id)).summary;
       }catch{/* malformed or incomplete output is a technical failure */}
     }
     const common={id:c.id,topic:c.handoff.question.id,latencyMs:r.latencyMs,
       markers:c.markers.map(m=>({...m,present:summary!==null&&numericMarkerPresent(summary,m)})),rubric:c.rubric,critical:c.critical,semanticReview:"pending" as const};
     return summary===null?{...common,transport:"invalid" as const,summary:null}:{...common,transport:"valid" as const,summary};
   });
   return results;
 };
 return {base:make("base"),adapter:make("adapter")};
}
export function adapterRuntimeBundles(raw:unknown){
 const rows=parseRuntimeBatch(raw,evaluationCases(),evaluationFingerprint());
 const make=(mode:keyof typeof RUNTIME_MODELS)=>prepareStudioBundle({action:"prepare",report:assembleEvaluationReport(RUNTIME_MODELS[mode],"baseline",rows[mode]),modelDigest:null});
 return {schema:ADAPTER_RUNTIME_SCHEMA,base:make("base"),adapter:make("adapter")};
}

export const HOLDOUT_RUNTIME_SCHEMA="financeos-peft-paired-holdout-v1";
/** Separate holdout format; never accepted as a development Studio bundle or training row. */
export function holdoutRuntimeBundles(raw:unknown){
 const manifest=holdoutPromptBatch(),rows=parseRuntimeBatch(raw,holdoutCases(),manifest.fingerprint);
 const make=(mode:keyof typeof RUNTIME_MODELS)=>{
   const results=rows[mode],validResponses=results.filter(r=>r.transport==="valid").length;
   const report={schema:"financeos-holdout-runtime-report-v1",suite:manifest.suite,fingerprint:manifest.fingerprint,model:RUNTIME_MODELS[mode],modelDigest:null,syntheticOnly:true,caseCount:results.length,validResponses,semanticReview:"required",results,trainingEligible:false,deployable:false};
   const reportHash=createHash("sha256").update(JSON.stringify(report)).digest("hex");
   const review={schema:"financeos-holdout-runtime-review-v1",reportHash,cases:results.map(r=>({id:r.id,verdict:r.transport==="valid"?"pending":"technical-failure",note:""}))};
   return {summary:{reportHash,validResponses},bundle:{schema:"financeos-holdout-runtime-bundle-v1",report,review}};
 };
 return {schema:HOLDOUT_RUNTIME_SCHEMA,base:make("base"),adapter:make("adapter")};
}
