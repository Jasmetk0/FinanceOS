import {createHash} from "node:crypto";
import {HOLDOUT_RUNTIME_SCHEMA,RUNTIME_MODELS,checkAdapterRuntimeTraining} from "./ai-adapter-runtime.ts";
import {inspectHoldout} from "./ai-holdout.ts";
import {holdoutCases} from "../shared/ai-holdout-cases.ts";
import {numericMarkerPresent} from "./ai-evaluation.ts";
import {MAX_TRAINING_REPORT_BYTES} from "../shared/ai-training-results.ts";
export const MAX_HOLDOUT_COMPARISON_BYTES=2*1024*1024;
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,k:string[])=>Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const sha=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const size=(v:unknown)=>Buffer.byteLength(JSON.stringify(v)??"","utf8");
type Verdict="pending"|"pass"|"fail"|"critical-failure"|"technical-failure";
type Outcome="pending"|"improved"|"regressed"|"both-pass"|"both-fail";
function validateBundle(raw:unknown,mode:keyof typeof RUNTIME_MODELS,suite:ReturnType<typeof inspectHoldout>){
 const cases=holdoutCases();
 if(!rec(raw)||!keys(raw,["schema","report","review"])||raw.schema!=="financeos-holdout-runtime-bundle-v1"||!rec(raw.report)||!rec(raw.review))throw Error("Invalid holdout bundle");
 const r=raw.report,v=raw.review,reportHash=sha(r);
 if(!keys(r,["schema","suite","fingerprint","model","modelDigest","syntheticOnly","caseCount","validResponses","semanticReview","results","trainingEligible","deployable"])||
 r.schema!=="financeos-holdout-runtime-report-v1"||r.suite!==suite.suite||r.fingerprint!==suite.fingerprint||r.model!==RUNTIME_MODELS[mode]||r.modelDigest!==null||
 r.syntheticOnly!==true||r.caseCount!==cases.length||r.semanticReview!=="required"||r.trainingEligible!==false||r.deployable!==false||!Array.isArray(r.results)||r.results.length!==cases.length||
 !keys(v,["schema","reportHash","cases"])||v.schema!=="financeos-holdout-runtime-review-v1"||v.reportHash!==reportHash||!Array.isArray(v.cases)||v.cases.length!==cases.length)throw Error("Incompatible holdout report or review");
 const results=r.results,decisions=v.cases;
 let validResponses=0;
 const rows=cases.map((c,i)=>{
   const a=results[i],d=decisions[i];
   if(!rec(a)||!keys(a,["id","topic","latencyMs","transport","summary","markers","rubric","critical","semanticReview"])||a.id!==c.id||a.topic!==c.handoff.question.id||
   typeof a.latencyMs!=="number"||!Number.isSafeInteger(a.latencyMs)||a.latencyMs<0||a.semanticReview!=="pending"||!equal(a.rubric,c.rubric)||!equal(a.critical,c.critical))throw Error("Invalid holdout result");
   const valid=a.transport==="valid";
   if(valid){if(typeof a.summary!=="string"||!a.summary.trim()||a.summary.trim()!==a.summary||a.summary.length>1200)throw Error("Invalid summary");validResponses++;}
   else if(a.transport!=="invalid"||a.summary!==null)throw Error("Invalid transport state");
   const summary=typeof a.summary==="string"?a.summary:null;
   const markers=c.markers.map(m=>({...m,present:summary!==null&&numericMarkerPresent(summary,m)}));
   if(!equal(a.markers,markers))throw Error("Inconsistent numeric markers");
   if(!rec(d)||!keys(d,["id","verdict","note"])||d.id!==c.id||typeof d.note!=="string"||d.note.length>500||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(d.note))throw Error("Invalid holdout decision");
   const verdict=d.verdict;
   if(!valid){if(verdict!=="technical-failure")throw Error("Technical failure cannot be overridden");}
   else if(verdict!=="pending"&&verdict!=="pass"&&verdict!=="fail"&&verdict!=="critical-failure")throw Error("Invalid semantic verdict");
   if((verdict==="fail"||verdict==="critical-failure")&&!d.note.trim())throw Error("Failed review requires note");
   return {id:c.id,topic:c.handoff.question.id,verdict:verdict as Verdict,summary,note:d.note,missingMarkers:markers.filter(m=>!m.present).map(({label,value,unit})=>({label,value,unit}))};
 });
 if(r.validResponses!==validResponses)throw Error("Invalid valid-response count");
 return {reportHash,reviewHash:sha(v),validResponses,rows};
}
function aggregate(rows:{outcome:Outcome;baseVerdict:Verdict;adapterVerdict:Verdict}[]){
 const count=(o:Outcome)=>rows.filter(r=>r.outcome===o).length;
 const pending=count("pending"),improved=count("improved"),regressed=count("regressed"),bothPass=count("both-pass"),bothFail=count("both-fail");
 return {cases:rows.length,pending,compared:rows.length-pending,improved,regressed,bothPass,bothFail,
 basePassRatePct:pending?null:100*(bothPass+regressed)/rows.length,adapterPassRatePct:pending?null:100*(bothPass+improved)/rows.length,deltaPctPoints:pending?null:100*(improved-regressed)/rows.length,
 baseCritical:rows.filter(r=>r.baseVerdict==="critical-failure").length,adapterCritical:rows.filter(r=>r.adapterVerdict==="critical-failure").length,
 baseTechnical:rows.filter(r=>r.baseVerdict==="technical-failure").length,adapterTechnical:rows.filter(r=>r.adapterVerdict==="technical-failure").length,
 newCritical:rows.filter(r=>r.outcome!=="pending"&&r.adapterVerdict==="critical-failure"&&r.baseVerdict!=="critical-failure").length,
 resolvedCritical:rows.filter(r=>r.outcome!=="pending"&&r.baseVerdict==="critical-failure"&&r.adapterVerdict!=="critical-failure").length,
 newTechnical:rows.filter(r=>r.outcome!=="pending"&&r.adapterVerdict==="technical-failure"&&r.baseVerdict!=="technical-failure").length,
 resolvedTechnical:rows.filter(r=>r.outcome!=="pending"&&r.baseVerdict==="technical-failure"&&r.adapterVerdict!=="technical-failure").length};
}
/** Original runtime report hashes bind both manual reviews to the selected
 * generation. This does not authenticate any imported evidence. */
export function compareHoldout(raw:unknown){
 if(!rec(raw)||!keys(raw,["trainingReport","manifest","base","adapter"])||size(raw)>MAX_HOLDOUT_COMPARISON_BYTES||
 size(raw.trainingReport)>MAX_TRAINING_REPORT_BYTES||size(raw.manifest)>64*1024||size(raw.base)>512*1024||size(raw.adapter)>512*1024||!rec(raw.manifest))throw Error("Invalid holdout comparison");
 const identity=checkAdapterRuntimeTraining(raw.trainingReport),m=raw.manifest,suite=inspectHoldout();
 if(!keys(m,["schema","syntheticOnly","identity","suite","fingerprint","runtime","baseReportHash","adapterReportHash","baseValidResponses","adapterValidResponses","caseCount","semanticReview","deployable","limitations"])||
 m.schema!==HOLDOUT_RUNTIME_SCHEMA||m.syntheticOnly!==true||m.deployable!==false||m.semanticReview!=="required"||m.suite!==suite.suite||m.fingerprint!==suite.fingerprint||m.caseCount!==suite.caseCount||!rec(m.identity)||
 !rec(m.runtime)||!keys(m.runtime,["engine","device","dtype","maxNewTokens","decoding"])||m.runtime.engine!=="transformers-peft"||(m.runtime.device!=="cpu"&&m.runtime.device!=="cuda")||m.runtime.dtype!=="float32"||m.runtime.maxNewTokens!==512||m.runtime.decoding!=="greedy-unconstrained"||
 !Array.isArray(m.limitations)||m.limitations.length>12||!m.limitations.every(v=>typeof v==="string"&&v.length<=500))throw Error("Invalid holdout manifest");
 const declared=m.identity;
 if(!keys(declared,Object.keys(identity))||Object.entries(identity).some(([k,v])=>declared[k]!==v))throw Error("Wrong generation identity");
 const base=validateBundle(raw.base,"base",suite),adapter=validateBundle(raw.adapter,"adapter",suite);
 if(base.reportHash!==m.baseReportHash||adapter.reportHash!==m.adapterReportHash||base.validResponses!==m.baseValidResponses||adapter.validResponses!==m.adapterValidResponses)throw Error("Report does not match manifest");
 const rows=base.rows.map((b,i)=>{
   const a=adapter.rows[i],bv=b.verdict,av=a.verdict;
   const outcome:Outcome=bv==="pending"||av==="pending"?"pending":bv==="pass"?(av==="pass"?"both-pass":"regressed"):(av==="pass"?"improved":"both-fail");
   return {id:b.id,topic:b.topic,outcome,baseVerdict:bv,adapterVerdict:av,baseSummary:b.summary,adapterSummary:a.summary,baseNote:b.note,adapterNote:a.note,baseMissingMarkers:b.missingMarkers,adapterMissingMarkers:a.missingMarkers};
 });
 const total=aggregate(rows),topics=[...new Set(rows.map(r=>r.topic))].map(topic=>({topic,...aggregate(rows.filter(r=>r.topic===topic))}));
 return {schema:"financeos-holdout-comparison-v1",suite:suite.suite,fingerprint:suite.fingerprint,identity,trainingReportHash:identity.trainingReportHash,manifestHash:sha(m),baseReportHash:base.reportHash,adapterReportHash:adapter.reportHash,baseReviewHash:base.reviewHash,adapterReviewHash:adapter.reviewHash,total,topics,rows,complete:total.pending===0,trainingEligible:false,deployable:false,
 limitations:["Numeric marker omissions are lexical warnings, not semantic verdicts.","Manual pass rates include technical failures and are withheld while any pair is pending.","Public authored holdout is not a blinded external evaluation; imported evidence is unauthenticated.","Do not tune or train on this holdout; no automatic release or deployment."]};
}
