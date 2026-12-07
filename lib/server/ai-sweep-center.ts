import {createHash} from "node:crypto";
import {compareAdapterImprovement,MAX_IMPROVEMENT_BYTES} from "./ai-improvement-analytics.ts";
import {parseTrainingResult,comparableTrainingLoss,trainingLossSummary} from "../shared/ai-training-results.ts";
import {trainingQuality,trainingReviewIdentity} from "./ai-training-quality.ts";
import {RELEASE_POLICY} from "./ai-release-gate.ts";
export const MAX_SWEEP_CENTER_BYTES=4*MAX_IMPROVEMENT_BYTES+256*1024+4096;
const variants=[{id:"baseline",rank:8,epochs:1,learningRate:0.0001},{id:"lower-learning-rate",rank:8,epochs:1,learningRate:0.00005},{id:"higher-rank",rank:16,epochs:1,learningRate:0.0001},{id:"second-epoch",rank:8,epochs:2,learningRate:0.0001}] as const;
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,k:string[])=>Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const size=(v:unknown)=>Buffer.byteLength(JSON.stringify(v)??"","utf8");
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
/** Compare original paired artifacts, not imported selection summaries. Unlike
 * the offline CLI, this does not inspect the original sweep directory or weights. */
export function compareSweepCenter(raw:unknown){
 if(!rec(raw)||!keys(raw,["trainingReview","runs"])||size(raw)>MAX_SWEEP_CENTER_BYTES||size(raw.trainingReview)>256*1024||!Array.isArray(raw.runs)||raw.runs.length!==4)throw Error("Invalid sweep evidence");
 const review=trainingReviewIdentity(raw.trainingReview),current=trainingQuality();
 if(!review.allExamplesMarkedPass)throw Error("Incomplete corpus review");
 const inputs=raw.runs;
 const firstInput=inputs[0];
 if(!rec(firstInput)||!rec(firstInput.comparison))throw Error("Invalid baseline");
 const first=parseTrainingResult(firstInput.comparison.trainingReport);
 if(first.kind!=="reviewed")throw Error("Expected reviewed LoRA report");
 let reference:unknown=null,runtimeReference:unknown=null,hardwareReference:unknown=null;
 let consistent=true;
 const rows=variants.map((variant,i)=>{
   const item=inputs[i];
   if(!rec(item)||!keys(item,["id","comparison"])||item.id!==variant.id||!rec(item.comparison)||size(item.comparison)>MAX_IMPROVEMENT_BYTES)throw Error("Invalid fixed variant");
   const comparison=item.comparison,pair=compareAdapterImprovement(comparison),report=parseTrainingResult(comparison.trainingReport);
   if(report.kind!=="reviewed"||report.trainingReviewHash!==review.reviewHash||report.datasetHash!==current.datasetHash||report.datasetSchema!==current.manifest.schema||
      !equal(report.train,current.manifest.train)||!equal(report.validation,current.manifest.validation)||
      !comparableTrainingLoss(first,report)||report.options.seed!==first.options.seed||report.options.method!=="lora"||report.options.dtype!=="float32"||
      report.options.rank!==variant.rank||report.options.epochs!==variant.epochs||report.options.learningRate!==variant.learningRate||
      Math.abs(report.validationLossBefore-first.validationLossBefore)>Math.max(1e-6,1e-5*Math.max(report.validationLossBefore,first.validationLossBefore)))throw Error("Incomparable training configuration");
   if(!rec(comparison.manifest)||!rec(comparison.trainingReport)||!rec(comparison.trainingReport.hardware))throw Error("Missing execution metadata");
   const hardware=Object.entries(comparison.trainingReport.hardware).filter(([k])=>k!=="freeBytes").sort(([a],[b])=>a<b?-1:a>b?1:0);
   if(i===0){runtimeReference=comparison.manifest.runtime;hardwareReference=hardware;}
   else if(!equal(runtimeReference,comparison.manifest.runtime)||!equal(hardwareReference,hardware))throw Error("Different declared runtime or hardware");
   const base=pair.rows.map(r=>[r.id,r.baseSummary,r.baseVerdict]);
   if(i===0)reference=base;else if(!equal(reference,base))consistent=false;
   const t=pair.total,p=RELEASE_POLICY;
   const checks=[{id:"complete-review",passed:pair.complete},{id:"pass-rate",passed:t.adapterPassRatePct!==null&&t.adapterPassRatePct>=p.minimumPassRatePct},{id:"critical",passed:t.adapterCritical<=p.maximumCritical},{id:"technical",passed:t.adapterTechnical<=p.maximumTechnical},{id:"regressions",passed:pair.complete&&t.regressed<=p.maximumRegressions},{id:"improvements",passed:pair.complete&&t.improved>=p.minimumImprovements}];
   return {id:variant.id,identity:pair.identity,options:report.options,trainableParameters:report.trainableParameters,loss:trainingLossSummary(report),metrics:t,topics:pair.topics,complete:pair.complete,blockers:checks.filter(c=>!c.passed).map(c=>c.id),evidence:{manifestHash:pair.manifestHash,baseReportHash:pair.baseReportHash,adapterReportHash:pair.adapterReportHash,baseReviewHash:pair.baseReviewHash,adapterReviewHash:pair.adapterReviewHash}};
 });
 const eligible=rows.filter(r=>!r.blockers.length),blockers=[];
 if(!rows.every(r=>r.complete))blockers.push("incomplete-review");
 if(!consistent)blockers.push("base-reference-inconsistent");
 if(!eligible.length)blockers.push("no-eligible-variant");
 const rank=(a:typeof rows[number],b:typeof rows[number])=>b.metrics.adapterPassRatePct!-a.metrics.adapterPassRatePct!||a.trainableParameters-b.trainableParameters||a.options.epochs-b.options.epochs;
 const ranked=blockers.length?[]:eligible.sort(rank);
 const payload={schema:"financeos-sweep-center-v1" as const,datasetHash:current.datasetHash,trainingReviewHash:review.reviewHash,policy:RELEASE_POLICY,rows,blockers,baseReferencesConsistent:consistent,rankedCandidates:ranked.map(r=>r.id),recommendedCandidates:ranked.filter(r=>rank(r,ranked[0])===0).map(r=>r.id),holdoutUsed:false,deployable:false,selection:null,
 limitations:["Imported declarations only; original sweep directory, weights and reviewer identity are not verified here.","The offline select_sweep.py command checks local files and original sweep manifests separately.","One seed and authored development data; no independent quality guarantee or automatic model activation."]};
 return {...payload,assessmentHash:createHash("sha256").update(JSON.stringify(payload)).digest("hex")};
}
