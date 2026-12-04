import {createHash} from "node:crypto";
import {evaluationCases,EVALUATION_SUITE} from "../shared/ai-evaluation-cases.ts";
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
export function adapterRuntimeBundles(raw:unknown){
 const cases=evaluationCases();
 if(!rec(raw)||!keys(raw,["fingerprint","base","adapter"])||raw.fingerprint!==evaluationFingerprint())throw Error("Invalid runtime result batch");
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
   return prepareStudioBundle({action:"prepare",report:assembleEvaluationReport(model,"baseline",results),modelDigest:null});
 };
 return {schema:ADAPTER_RUNTIME_SCHEMA,base:make("base"),adapter:make("adapter")};
}
