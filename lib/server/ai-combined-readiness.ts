import {createHash} from "node:crypto";
import {assessDevelopmentCandidate,MAX_RELEASE_GATE_BYTES} from "./ai-release-gate.ts";
import {compareHoldout,MAX_HOLDOUT_COMPARISON_BYTES} from "./ai-holdout-comparison.ts";
export const MAX_COMBINED_READINESS_BYTES=MAX_RELEASE_GATE_BYTES+MAX_HOLDOUT_COMPARISON_BYTES;
export const HOLDOUT_POLICY=Object.freeze({id:"financeos-authored-holdout-screen-v1",minimumPassRatePct:90,maximumCritical:0,maximumTechnical:0,maximumRegressions:0});
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,k:string[])=>Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const size=(v:unknown)=>Buffer.byteLength(JSON.stringify(v)??"","utf8");
const sha=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
/** Recompute both screens from original evidence. Never accept imported
 * assessment summaries as proof. Public authored holdout is not external validation. */
export function assessCombinedReadiness(raw:unknown){
 if(!rec(raw)||!keys(raw,["development","holdout"])||size(raw)>MAX_COMBINED_READINESS_BYTES||size(raw.development)>MAX_RELEASE_GATE_BYTES||size(raw.holdout)>MAX_HOLDOUT_COMPARISON_BYTES)throw Error("Invalid readiness evidence");
 const development=assessDevelopmentCandidate(raw.development),holdout=compareHoldout(raw.holdout);
 if(development.evidence.trainingReportHash!==holdout.trainingReportHash||Object.entries(development.identity).some(([k,v])=>holdout.identity[k as keyof typeof holdout.identity]!==v))throw Error("Different model generations");
 const t=holdout.total,p=HOLDOUT_POLICY;
 const checks=[
   {id:"development-screen",passed:development.developmentEligible},
   {id:"holdout-review",passed:holdout.complete},
   {id:"holdout-pass-rate",passed:t.adapterPassRatePct!==null&&t.adapterPassRatePct>=p.minimumPassRatePct},
   {id:"holdout-critical",passed:t.adapterCritical<=p.maximumCritical},
   {id:"holdout-technical",passed:t.adapterTechnical<=p.maximumTechnical},
   {id:"holdout-regressions",passed:holdout.complete&&t.regressed<=p.maximumRegressions}
 ];
 const blockers=[...development.blockers.map(id=>"development:"+id),...checks.filter(c=>!c.passed).map(c=>c.id)];
 const payload={schema:"financeos-combined-readiness-v1" as const,identity:development.identity,developmentPolicy:development.policy,holdoutPolicy:p,
  evidence:{developmentAssessmentHash:development.assessmentHash,development:development.evidence,holdout:{suite:holdout.suite,fingerprint:holdout.fingerprint,trainingReportHash:holdout.trainingReportHash,manifestHash:holdout.manifestHash,baseReportHash:holdout.baseReportHash,adapterReportHash:holdout.adapterReportHash,baseReviewHash:holdout.baseReviewHash,adapterReviewHash:holdout.adapterReviewHash}},
  development:{eligible:development.developmentEligible,checks:development.checks,blockers:development.blockers,metrics:development.metrics},
  holdout:{complete:holdout.complete,metrics:t,topics:holdout.topics},checks,blockers,syntheticScreensPassed:blockers.length===0,deployable:false,
  productionBlockers:["blinded-external-evaluation-required","trusted-runtime-provenance-and-live-verification-required","explicit-production-approval-required"],
  limitations:["These are two distinct authored synthetic screens, not a pooled accuracy score or a blinded independent external test.","The holdout screen permits a tie with an already strong base, but no regressions. Do not tune against it.","Imported model and review identities are unauthenticated. No statistical guarantee or production approval is implied.","No model activation, training, persistence or deployment."]};
 return {...payload,assessmentHash:sha(payload)};
}
