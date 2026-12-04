import {trainingQuality,trainingReviewTemplate,summarizeTrainingReview} from "./ai-training-quality.ts";
import {trainingExamples} from "./ai-training-data.ts";
import {approvedQuestionPrompt} from "./local-model-probe.ts";
export const MAX_TRAINING_REVIEW_BYTES=256*1024;
export const TRAINING_STUDIO_SCHEMA="financeos-training-studio-v1" as const;
/** Read-only authored synthetic material, no real data or model service. */
export function trainingStudioSnapshot(){
 const quality=trainingQuality(),review=trainingReviewTemplate(),examples=trainingExamples();
 if(review.datasetHash!==quality.datasetHash||examples.length!==quality.rows.length)throw Error("Corpus mismatch");
 const rows=quality.rows.map((row,i)=>{
   if(row.id!==examples[i].id||row.id!==review.cases[i].id||row.exampleHash!==review.cases[i].exampleHash)throw Error("Case mismatch");
   const handoff=examples[i].handoff;
   const prompt=approvedQuestionPrompt(handoff).prompt;
   return {...row,prompt,expectedAnswer:JSON.stringify({summary:row.summary,evidenceIds:handoff.evidence.map(e=>e.id)})};
 });
 return {schema:TRAINING_STUDIO_SCHEMA,datasetHash:quality.datasetHash,manifest:quality.manifest,topics:quality.topics,rows,review};
}
/** The same validation gate and exact portable review schema as the CLI.
 * A completed review is not an authenticated or independent expert judgment. */
export function checkTrainingStudioReview(raw:unknown){
 if(Buffer.byteLength(JSON.stringify(raw)??"","utf8")>MAX_TRAINING_REVIEW_BYTES)throw Error("Review too large");
 const summary=summarizeTrainingReview(raw);
 const candidate=raw as ReturnType<typeof trainingReviewTemplate>;
 const review={schema:candidate.schema,datasetHash:candidate.datasetHash,cases:candidate.cases.map(c=>({id:c.id,exampleHash:c.exampleHash,verdict:c.verdict,note:c.note}))};
 return {review,summary};
}
export type TrainingStudioSnapshot=ReturnType<typeof trainingStudioSnapshot>;
export type TrainingStudioReview=TrainingStudioSnapshot["review"];
