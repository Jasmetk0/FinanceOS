import {createHash} from "node:crypto";
import {compareAdapterImprovement,MAX_IMPROVEMENT_BYTES} from "./ai-improvement-analytics.ts";
import {inspectModelFileCheck,MAX_FILE_CHECK_BYTES} from "../shared/ai-model-file-check.ts";
import {parseTrainingResult} from "../shared/ai-training-results.ts";
import {trainingReviewIdentity,trainingQuality} from "./ai-training-quality.ts";
export const MAX_RELEASE_GATE_BYTES=4*1024*1024;
export const RELEASE_POLICY=Object.freeze({id:"financeos-development-candidate-v1",minimumPassRatePct:90,maximumCritical:0,maximumTechnical:0,maximumRegressions:0,minimumImprovements:1});
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const size=(v:unknown)=>Buffer.byteLength(JSON.stringify(v)??"","utf8");
const sha=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
/** Preliminary development screen only. Recompute from original evidence,
 * never accept a caller-supplied verdict. No deployment permission or state. */
export function assessDevelopmentCandidate(raw:unknown){
 if(!rec(raw)||Object.keys(raw).length!==3||!["comparison","fileCheck","trainingReview"].every(k=>Object.hasOwn(raw,k))||
 size(raw)>MAX_RELEASE_GATE_BYTES||size(raw.comparison)>MAX_IMPROVEMENT_BYTES||size(raw.fileCheck)>MAX_FILE_CHECK_BYTES||size(raw.trainingReview)>256*1024||!rec(raw.comparison))throw Error("Invalid candidate evidence");
 const pair=compareAdapterImprovement(raw.comparison),training=parseTrainingResult(raw.comparison.trainingReport);
 if(training.kind!=="reviewed")throw Error("Not a training generation");
 const files=inspectModelFileCheck(raw.fileCheck,raw.comparison.trainingReport);
 const review=trainingReviewIdentity(raw.trainingReview),current=trainingQuality();
 const currentCorpus=training.datasetSchema===current.manifest.schema&&training.datasetHash===current.datasetHash&&
 training.train.count===current.manifest.train.count&&training.train.sha256===current.manifest.train.sha256&&
 training.validation.count===current.manifest.validation.count&&training.validation.sha256===current.manifest.validation.sha256;
 const t=pair.total,p=RELEASE_POLICY;
 const checks=[
   {id:"current-corpus",passed:currentCorpus},
   {id:"training-review",passed:review.allExamplesMarkedPass&&review.datasetHash===training.datasetHash},
   {id:"training-review-binding",passed:training.trainingReviewHash!==null&&training.trainingReviewHash===review.reviewHash},
   {id:"file-identities",passed:files.configMatch==="matched"},
   {id:"paired-review",passed:pair.complete},
   {id:"pass-rate",passed:t.adapterPassRatePct!==null&&t.adapterPassRatePct>=p.minimumPassRatePct},
   {id:"critical",passed:t.adapterCritical<=p.maximumCritical},
   {id:"technical",passed:t.adapterTechnical<=p.maximumTechnical},
   {id:"regressions",passed:pair.complete&&t.regressed<=p.maximumRegressions},
   {id:"improvements",passed:pair.complete&&t.improved>=p.minimumImprovements}
 ];
 const blockers=checks.filter(c=>!c.passed).map(c=>c.id);
 const payload={schema:"financeos-development-release-assessment-v1" as const,policy:p,identity:pair.identity,
   evidence:{trainingReportHash:pair.trainingReportHash,manifestHash:pair.manifestHash,baseReportHash:pair.baseReportHash,adapterReportHash:pair.adapterReportHash,baseReviewHash:pair.baseReviewHash,adapterReviewHash:pair.adapterReviewHash,trainingReviewHash:review.reviewHash,fileCheckHash:sha(raw.fileCheck)},
   checks,blockers,developmentEligible:blockers.length===0,deployable:false,productionBlockers:["independent-holdout-evaluation-required","trusted-runtime-provenance-and-live-verification-required","explicit-production-approval-required"],metrics:t,
   limitations:["The supplied canonical review identity must match the declared training report. This detects mismatches but is not authenticated proof of reviewer identity or execution.",
   "All report and file observations are unauthenticated declarations; this is a development screen, not proof of actual model identity.",
   "Policy thresholds are conservative engineering defaults, not statistical guarantees. Only one paired development run is assessed.",
   "No runtime activation, state change or production authorization is performed."]};
 return {...payload,assessmentHash:sha(payload)};
}
