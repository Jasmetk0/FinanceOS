import {createReviewTemplate,summarizeEvaluation,validateEvaluationReport} from "./ai-evaluation-review.ts";
export const STUDIO_SCHEMA="financeos-evaluation-studio-v1" as const;
export const MAX_STUDIO_BYTES=512*1024;
type Review=ReturnType<typeof createReviewTemplate>;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,expected:string[])=>Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const digest=(v:unknown):v is string|null=>v===null||(typeof v==="string"&&/^(?:sha256:)?[a-f0-9]{64}$/.test(v));
/** Portable, synthetic-only archive. Shape, case identity, numeric markers
 * and review binding are checked, not provenance or human judgment. */
export function prepareStudioBundle(raw:unknown){
 if(!record(raw))throw Error("Invalid studio bundle");
 let report:ReturnType<typeof validateEvaluationReport>,review:Review,modelDigest:string|null;
 if(raw.action==="prepare"&&keys(raw,["action","report","modelDigest"])&&digest(raw.modelDigest)){
   report=validateEvaluationReport(raw.report);review=createReviewTemplate(report);modelDigest=raw.modelDigest;
 }else if(raw.action==="validate"&&keys(raw,["action","bundle"])){
   const b=raw.bundle;
   if(!record(b)||!keys(b,["schema","modelDigest","report","review"])||b.schema!==STUDIO_SCHEMA||!digest(b.modelDigest))throw Error("Invalid bundle");
   report=validateEvaluationReport(b.report);
   summarizeEvaluation(report,b.review);
   // Reconstruct a review from its validated decisions, not arbitrary fields.
   const template=createReviewTemplate(report);
   if(!record(b.review)||!Array.isArray(b.review.cases))throw Error("Missing review");
   review={...template,cases:template.cases.map((c,i)=>({id:c.id,verdict:(b.review as {cases:{verdict:string}[]}).cases[i].verdict}))};
   modelDigest=b.modelDigest;
 }else throw Error("Invalid studio request");
 const bundle={schema:STUDIO_SCHEMA,modelDigest,report,review};
 return {bundle,summary:summarizeEvaluation(report,review)};
}
export type StudioBundle=ReturnType<typeof prepareStudioBundle>["bundle"];
