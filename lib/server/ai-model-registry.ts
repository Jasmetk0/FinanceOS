import {createHash} from "node:crypto";
import {parseTrainingResult,MAX_TRAINING_REPORT_BYTES,trainingLossSummary} from "../shared/ai-training-results.ts";
import {prepareStudioBundle,MAX_STUDIO_BYTES} from "./ai-evaluation-studio.ts";
export const MODEL_REGISTRY_SCHEMA="financeos-model-generation-v1";
export const MAX_GENERATION_BYTES=3*1024*1024;
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,k:string[])=>Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const sha=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const size=(v:unknown)=>Buffer.byteLength(JSON.stringify(v)??"","utf8");
const label=(v:unknown):v is string=>typeof v==="string"&&v.length>=1&&v.length<=80&&v===v.trim()&&!/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(v);
/** Registry links are explicit operator declarations, not proof that the
 * evaluated runtime was built from the trained adapter. Never authorizes deployment. */
export function buildModelGeneration(raw:unknown){
 if(!rec(raw)||!keys(raw,["schema","name","trainingReport","benchmarkBundles","declaredRuntimeLink"])||raw.schema!==MODEL_REGISTRY_SCHEMA||!label(raw.name)||
 !Array.isArray(raw.benchmarkBundles)||raw.benchmarkBundles.length>5||raw.benchmarkBundles.length===1||
 typeof raw.declaredRuntimeLink!=="boolean"||raw.declaredRuntimeLink!==(raw.benchmarkBundles.length>0)||size(raw)>MAX_GENERATION_BYTES||size(raw.trainingReport)>MAX_TRAINING_REPORT_BYTES)throw Error("Invalid generation");
 const training=parseTrainingResult(raw.trainingReport);
 if(training.kind!=="reviewed")throw Error("Smoke tests are not model generations");
 const seen=new Set<string>();
 const runs=raw.benchmarkBundles.map(b=>{
   if(size(b)>MAX_STUDIO_BYTES)throw Error("Bundle too large");
   const result=prepareStudioBundle({action:"validate",bundle:b});
   if(!result.bundle.modelDigest||seen.has(result.summary.reportHash))throw Error("Missing digest or repeated run");
   seen.add(result.summary.reportHash);
   return result;
 });
 const first=runs[0];
 const digest=first?.bundle.modelDigest?.replace(/^sha256:/,"")??null;
 if(first&&runs.some(r=>r.summary.model!==first.summary.model||r.bundle.modelDigest?.replace(/^sha256:/,"")!==digest||
 r.bundle.report.suite!==first.bundle.report.suite||r.bundle.report.fingerprint!==first.bundle.report.fingerprint||JSON.stringify(r.summary.prompt)!==JSON.stringify(first.summary.prompt)))throw Error("Inconsistent runtime evidence");
 const sums=runs.map(r=>r.summary);
 const pending=sums.reduce((n,s)=>n+s.semantic.pending,0),critical=sums.reduce((n,s)=>n+s.semantic.critical,0),technical=sums.reduce((n,s)=>n+s.semantic.technical,0);
 const total=sums.reduce((n,s)=>n+s.caseCount,0),passed=sums.reduce((n,s)=>n+s.semantic.passed,0);
 const benchmark=first?{model:first.summary.model,declaredDigest:digest!,suite:first.bundle.report.suite,fingerprint:first.bundle.report.fingerprint,prompt:first.summary.prompt,
   repetitions:runs.length,totalCases:total,pending,critical,technical,passRatePct:pending?null:100*passed/total,
   worstPassRatePct:pending?null:Math.min(...sums.map(s=>100*s.semantic.passed/s.caseCount)),reportHashes:sums.map(s=>s.reportHash),
   reviewHashes:runs.map(r=>sha(r.bundle.review)),linkStatus:"operator-declared-unverified" as const}:null;
 const source={schema:MODEL_REGISTRY_SCHEMA,name:raw.name,trainingReport:raw.trainingReport,benchmarkBundles:runs.map(r=>r.bundle),declaredRuntimeLink:raw.declaredRuntimeLink};
 return {source,summary:{name:raw.name,generationId:sha(source),trainingReportHash:sha(raw.trainingReport),adapterSha256:training.adapterSha256,
   datasetSchema:training.datasetSchema,datasetHash:training.datasetHash,baseModelType:training.baseModelType,baseIdentity:sha(training.baseFiles),
   options:training.options,loss:trainingLossSummary(training),benchmark,weightsVerified:false,deployable:false,
   limitations:["Imported reports and review decisions are not authenticated.","Adapter SHA-256 and runtime digest identify different artifacts; their relationship is only operator-declared.","Loss and development benchmark results do not establish independent semantic generalization.","Registration never activates or promotes a model."]}};
}
export type ModelGeneration=ReturnType<typeof buildModelGeneration>;
