import {createHash} from "node:crypto";
import {ADAPTER_RUNTIME_SCHEMA,RUNTIME_MODELS,checkAdapterRuntimeTraining} from "./ai-adapter-runtime.ts";
import {prepareStudioBundle,MAX_STUDIO_BYTES} from "./ai-evaluation-studio.ts";
import {MAX_TRAINING_REPORT_BYTES} from "../shared/ai-training-results.ts";
export const MAX_IMPROVEMENT_BYTES=2*1024*1024;
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,k:string[])=>Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const size=(v:unknown)=>Buffer.byteLength(JSON.stringify(v)??"","utf8");
const sha=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
type Outcome="pending"|"improved"|"regressed"|"both-pass"|"both-fail";
function aggregate(rows:{outcome:Outcome;baseVerdict:string;adapterVerdict:string}[]){
 const count=(o:Outcome)=>rows.filter(r=>r.outcome===o).length;
 const pending=count("pending"),improved=count("improved"),regressed=count("regressed"),bothPass=count("both-pass"),bothFail=count("both-fail");
 return {cases:rows.length,pending,compared:rows.length-pending,improved,regressed,bothPass,bothFail,
   basePassRatePct:pending?null:100*(bothPass+regressed)/rows.length,
   adapterPassRatePct:pending?null:100*(bothPass+improved)/rows.length,
   deltaPctPoints:pending?null:100*(improved-regressed)/rows.length,
   baseCritical:rows.filter(r=>r.baseVerdict==="critical-failure").length,
   adapterCritical:rows.filter(r=>r.adapterVerdict==="critical-failure").length,
   baseTechnical:rows.filter(r=>r.baseVerdict==="technical-failure").length,
   adapterTechnical:rows.filter(r=>r.adapterVerdict==="technical-failure").length,
   newCritical:rows.filter(r=>r.outcome!=="pending"&&r.adapterVerdict==="critical-failure"&&r.baseVerdict!=="critical-failure").length,
   resolvedCritical:rows.filter(r=>r.outcome!=="pending"&&r.baseVerdict==="critical-failure"&&r.adapterVerdict!=="critical-failure").length,
   newTechnical:rows.filter(r=>r.outcome!=="pending"&&r.adapterVerdict==="technical-failure"&&r.baseVerdict!=="technical-failure").length};
}
/** A single paired development experiment, not statistical independence or
 * proof that the supplied report was produced by the actual local runtime. */
export function compareAdapterImprovement(raw:unknown){
 if(!rec(raw)||!keys(raw,["trainingReport","manifest","base","adapter"])||size(raw)>MAX_IMPROVEMENT_BYTES||
 size(raw.trainingReport)>MAX_TRAINING_REPORT_BYTES||size(raw.base)>MAX_STUDIO_BYTES||size(raw.adapter)>MAX_STUDIO_BYTES||size(raw.manifest)>64*1024||!rec(raw.manifest))throw Error("Invalid comparison");
 const identity=checkAdapterRuntimeTraining(raw.trainingReport),m=raw.manifest;
 if(!keys(m,["schema","syntheticOnly","identity","suite","fingerprint","runtime","baseReportHash","adapterReportHash","baseValidResponses","adapterValidResponses","caseCount","semanticReview","deployable","limitations"])||
 m.schema!==ADAPTER_RUNTIME_SCHEMA||m.syntheticOnly!==true||m.deployable!==false||m.semanticReview!=="required"||!rec(m.identity)||
 !rec(m.runtime)||!keys(m.runtime,["engine","device","dtype","maxNewTokens","decoding"])||m.runtime.engine!=="transformers-peft"||
 (m.runtime.device!=="cpu"&&m.runtime.device!=="cuda")||m.runtime.dtype!=="float32"||m.runtime.maxNewTokens!==512||m.runtime.decoding!=="greedy-unconstrained"||
 !Array.isArray(m.limitations)||m.limitations.length>12||!m.limitations.every(v=>typeof v==="string"&&v.length<=500))throw Error("Invalid paired manifest");
 const declared=m.identity;
 if(!keys(declared,Object.keys(identity))||Object.entries(identity).some(([k,v])=>declared[k]!==v))throw Error("Wrong generation identity");
 const base=prepareStudioBundle({action:"validate",bundle:raw.base}),adapter=prepareStudioBundle({action:"validate",bundle:raw.adapter});
 for(const [side,mode,reportHash,validResponses] of [[base,"base",m.baseReportHash,m.baseValidResponses],[adapter,"adapter",m.adapterReportHash,m.adapterValidResponses]] as const){
   if(side.bundle.modelDigest!==null||side.summary.model!==RUNTIME_MODELS[mode]||side.summary.prompt.id!=="baseline"||side.summary.reportHash!==reportHash||
     side.summary.validResponses!==validResponses||side.summary.caseCount!==m.caseCount||side.bundle.report.suite!==m.suite||side.bundle.report.fingerprint!==m.fingerprint)throw Error("Report does not match manifest");
 }
 const rows=base.bundle.report.results.map((b,i)=>{
   const a=adapter.bundle.report.results[i],bv=base.bundle.review.cases[i].verdict,av=adapter.bundle.review.cases[i].verdict;
   const outcome:Outcome=bv==="pending"||av==="pending"?"pending":bv==="pass"?(av==="pass"?"both-pass":"regressed"):(av==="pass"?"improved":"both-fail");
   return {id:b.id,topic:b.topic,baseVerdict:bv,adapterVerdict:av,outcome,baseSummary:b.summary,adapterSummary:a.summary};
 });
 const total=aggregate(rows),topics=[...new Set(rows.map(r=>r.topic))].map(topic=>({topic,...aggregate(rows.filter(r=>r.topic===topic))}));
 return {schema:"financeos-adapter-improvement-v1" as const,identity,trainingReportHash:sha(raw.trainingReport),manifestHash:sha(m),baseReportHash:base.summary.reportHash,adapterReportHash:adapter.summary.reportHash,
   baseReviewHash:sha(base.bundle.review),adapterReviewHash:sha(adapter.bundle.review),total,topics,rows,complete:total.pending===0,deployable:false,
   limitations:["Pass rate is manual case-level rubric success including technical failures; pending pairs are not classified as improvement or regression.",
   "Critical transitions count completed pairs, including changes between different kinds of failure. Resolved critical does not imply a passing answer.",
   "Single paired development experiment; imported manifest, weights and reviewer identities are not authenticated.",
   "No statistical significance, independent generalization, runtime provenance, automatic selection or deployment."]};
}
