export const TRAINING_PLAN_SCHEMA="financeos-training-plan-v1" as const;
export type TrainingOptions={method:"lora"|"qlora";device:"cpu"|"cuda";dtype:"float32"|"bfloat16";epochs:number;rank:number;learningRate:number;maxLength:number;seed:number};
export type TrainingPlan={schema:typeof TRAINING_PLAN_SCHEMA;datasetHash:string;options:TrainingOptions};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,expected:string[])=>Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isInteger(v)&&v>=min&&v<=max;
export function defaultTrainingOptions():TrainingOptions{return {method:"lora",device:"cpu",dtype:"float32",epochs:1,rank:8,learningRate:0.0001,maxLength:4096,seed:42};}
export function parseTrainingPlan(raw:unknown):TrainingPlan{
 if(!record(raw)||!keys(raw,["schema","datasetHash","options"])||raw.schema!==TRAINING_PLAN_SCHEMA||typeof raw.datasetHash!=="string"||!/^[a-f0-9]{64}$/.test(raw.datasetHash)||!record(raw.options))throw Error("Invalid training plan");
 const o=raw.options;
 if(!keys(o,["method","device","dtype","epochs","rank","learningRate","maxLength","seed"])||
 (o.method!=="lora"&&o.method!=="qlora")||(o.device!=="cpu"&&o.device!=="cuda")||(o.dtype!=="float32"&&o.dtype!=="bfloat16")||
 (o.device!=="cuda"&&(o.method==="qlora"||o.dtype==="bfloat16"))||!integer(o.epochs,1,3)||!integer(o.rank,1,32)||
 !integer(o.maxLength,256,8192)||!integer(o.seed,0,4294967295)||typeof o.learningRate!=="number"||!Number.isFinite(o.learningRate)||o.learningRate<1e-6||o.learningRate>1e-3)throw Error("Invalid training options");
 return {schema:TRAINING_PLAN_SCHEMA,datasetHash:raw.datasetHash,options:{method:o.method,device:o.device,dtype:o.dtype,epochs:o.epochs,rank:o.rank,learningRate:o.learningRate,maxLength:o.maxLength,seed:o.seed}};
}
export function createTrainingPlan(datasetHash:string,options:TrainingOptions){return parseTrainingPlan({schema:TRAINING_PLAN_SCHEMA,datasetHash,options});}
/** Imported preflight is an untrusted diagnostic declaration, not a permission
 * or proof of compatible hardware. Project only bounded descriptive metrics. */
export function inspectPlanPreflight(raw:unknown,plan:TrainingPlan,expected:{train:number;validation:number}){
 if(!record(raw)||raw.schema!=="financeos-training-preflight-v1"||JSON.stringify(parseTrainingPlan(raw.plan))!==JSON.stringify(parseTrainingPlan(plan))||
 raw.weightsLoaded!==false||raw.weightsModified!==false||!record(raw.hardware)||!record(raw.review)||raw.review.datasetHash!==plan.datasetHash||
 !record(raw.splits)||(raw.modelType!=="llama"&&raw.modelType!=="qwen2")||!integer(raw.contextLimit,2,plan.options.maxLength)||
 !integer(raw.baseWeightFileBytes,1,Number.MAX_SAFE_INTEGER)||typeof raw.readyByReview!=="boolean"||raw.readyByReview!==(raw.review.allExamplesMarkedPass===true))throw Error("Incompatible preflight");
 const h=raw.hardware;
 if(h.device!==plan.options.device||h.method!==plan.options.method||h.dtype!==plan.options.dtype)throw Error("Hardware declaration mismatch");
 let freeBytes:number|null=null,totalBytes:number|null=null;
 if(h.device==="cuda"){
   if(!integer(h.totalBytes,1,Number.MAX_SAFE_INTEGER)||!integer(h.freeBytes,0,h.totalBytes))throw Error("Invalid GPU memory");
   freeBytes=h.freeBytes;totalBytes=h.totalBytes;
 }
 const split=(name:"train"|"validation")=>{
   const s=(raw.splits as Record<string,unknown>)[name];
   if(!record(s)||s.count!==expected[name]||!integer(s.minTokens,1,raw.contextLimit as number)||!integer(s.maxTokens,s.minTokens,raw.contextLimit as number)||
     !integer(s.totalTokens,s.minTokens*expected[name],s.maxTokens*expected[name])||!integer(s.answerTokens,expected[name],s.totalTokens))throw Error("Invalid token counts");
   return {count:expected[name],minTokens:s.minTokens,maxTokens:s.maxTokens,totalTokens:s.totalTokens,answerTokens:s.answerTokens};
 };
 return {modelType:raw.modelType,contextLimit:raw.contextLimit,baseWeightFileBytes:raw.baseWeightFileBytes,freeBytes,totalBytes,readyByReview:raw.readyByReview,train:split("train"),validation:split("validation")};
}
