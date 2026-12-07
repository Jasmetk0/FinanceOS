import {createHash} from "node:crypto";
import {holdoutCases,HOLDOUT_SUITE} from "../shared/ai-holdout-cases.ts";
import {evaluationCases,EVALUATION_SUITE} from "../shared/ai-evaluation-cases.ts";
import {trainingExamples,normalizeTrainingQuestion,TRAINING_DATASET} from "./ai-training-data.ts";
import {approvedQuestionPrompt} from "./local-model-probe.ts";
import {evaluationFingerprint,numericMarkerPresent} from "./ai-evaluation.ts";
const sha=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
type Handoff=ReturnType<typeof holdoutCases>[number]["handoff"];
const identities=(h:Handoff)=>[sha(approvedQuestionPrompt(h).prompt),sha(h.evidence),normalizeTrainingQuestion(h.customQuestion??h.question.text)];
/** Reject exact prompt, evidence and normalized question overlaps in every
 * holdout case; no claim of semantic independence or authenticated authorship. */
export function inspectHoldout(){
 const cases=holdoutCases(),training=trainingExamples(),development=evaluationCases();
 const excluded=[...training,...development].map(c=>identities(c.handoff));
 const blocked=[new Set(excluded.map(x=>x[0])),new Set(excluded.map(x=>x[1])),new Set(excluded.map(x=>x[2]))];
 const seen=[new Set<string>(),new Set<string>(),new Set<string>()],ids=new Set<string>();
 for(const c of cases){
   if(ids.has(c.id)||!c.rubric.length||!c.critical.length||!c.markers.every(m=>c.handoff.evidence.some(e=>numericMarkerPresent(e.detail,m))))throw Error("Invalid holdout case: "+c.id);
   ids.add(c.id);
   for(const [i,key] of identities(c.handoff).entries()){
     if(!key||blocked[i].has(key)||seen[i].has(key))throw Error("Holdout identity overlap: "+c.id);
     seen[i].add(key);
   }
 }
 const topics=[...new Set(cases.map(c=>c.handoff.question.id))].map(topic=>({topic,count:cases.filter(c=>c.handoff.question.id===topic).length}));
 return {schema:"financeos-holdout-manifest-v1",suite:HOLDOUT_SUITE,fingerprint:sha(cases),syntheticOnly:true,caseCount:cases.length,topics,
   excluded:{trainingDataset:TRAINING_DATASET,trainingCount:training.length,developmentSuite:EVALUATION_SUITE,developmentFingerprint:evaluationFingerprint(),developmentCount:development.length},
   checks:{distinctIds:true,exactPromptDisjoint:true,exactEvidenceDisjoint:true,normalizedQuestionsDisjoint:true,expectedMarkersInEvidence:true},
   trainingEligible:false,deployable:false,limitations:["Public authored cases are not a blinded external evaluation.","Exact and normalized identity separation is not semantic independence.","Shared calculators and human rubrics require independent review. No model quality was measured."]};
}
/** Inference input is distinct from review material and contains no rubric or expected answer. */
export function holdoutPromptBatch(){
 const m=inspectHoldout();
 return {schema:"financeos-holdout-prompts-v1",suite:m.suite,fingerprint:m.fingerprint,cases:holdoutCases().map(c=>({id:c.id,prompt:approvedQuestionPrompt(c.handoff).prompt}))};
}
export function holdoutReviewMaterial(){
 const m=inspectHoldout();
 return {schema:"financeos-holdout-review-material-v1",suite:m.suite,fingerprint:m.fingerprint,cases:holdoutCases(),trainingEligible:false};
}
