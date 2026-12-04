import {parseTrainingPlan} from "./ai-training-plan.ts";
export const MAX_TRAINING_REPORT_BYTES=512*1024;
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,k:string[])=>Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const int=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const loss=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=1e6;
const version=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9.+_-]{1,80}$/.test(v);
function metrics(raw:Record<string,unknown>){
 if(!int(raw.trainableParameters,1,Number.MAX_SAFE_INTEGER)||!int(raw.totalParameters,raw.trainableParameters+1,Number.MAX_SAFE_INTEGER)||!loss(raw.validationLossBefore)||!Array.isArray(raw.epochs)||raw.epochs.length<1||raw.epochs.length>3||!rec(raw.versions))throw Error("Invalid metrics");
 const epochs=raw.epochs.map((e,i)=>{
   if(!rec(e)||!keys(e,["epoch","trainLoss","validationLoss"])||e.epoch!==i+1||!loss(e.trainLoss)||!loss(e.validationLoss))throw Error("Invalid epoch");
   return {epoch:i+1,trainLoss:e.trainLoss,validationLoss:e.validationLoss};
 });
 const v=raw.versions;
 if(!version(v.torch)||!version(v.transformers)||!version(v.peft))throw Error("Invalid versions");
 return {trainableParameters:raw.trainableParameters,totalParameters:raw.totalParameters,validationLossBefore:raw.validationLossBefore,epochs,versions:{torch:v.torch,transformers:v.transformers,peft:v.peft}};
}
function split(raw:unknown){
 if(!rec(raw)||!int(raw.count,1,100000)||!hash(raw.sha256))throw Error("Invalid split");
 return {count:raw.count,sha256:raw.sha256};
}
/** Imported reports are declarations only. Do not execute files or load models.
 * Historical corpus reports may be displayed, not authorized or promoted. */
export function parseTrainingResult(raw:unknown){
 if(!rec(raw)||raw.syntheticOnly!==true||new TextEncoder().encode(JSON.stringify(raw)).length>MAX_TRAINING_REPORT_BYTES)throw Error("Invalid report");
 const m=metrics(raw);
 if(raw.schema==="financeos-lora-smoke-result-v1"){
   if(raw.randomTinyModel!==true||raw.deployable!==false||raw.semanticQualityMeasured!==false||raw.baseFilesUnchanged!==true||raw.adapterReloadMatches!==true||raw.disabledAdapterMatchesBase!==true||
   !int(raw.trainRows,1,100000)||!int(raw.validationRows,1,100000)||!int(raw.changedAdapterTensors,1,Number.MAX_SAFE_INTEGER)||!int(raw.frozenTensorsUnchanged,1,Number.MAX_SAFE_INTEGER)||typeof raw.maxLogitDifference!=="number"||!Number.isFinite(raw.maxLogitDifference)||raw.maxLogitDifference<=0)throw Error("Invalid smoke report");
   return {...m,kind:"smoke" as const,trainCount:raw.trainRows,validationCount:raw.validationRows,changedAdapterTensors:raw.changedAdapterTensors,maxLogitDifference:raw.maxLogitDifference};
 }
 if(raw.schema!=="financeos-lora-run-v1"||raw.runKind!=="reviewed-corpus"||!rec(raw.dataset)||raw.dataset.syntheticOnly!==true||
 typeof raw.dataset.schema!=="string"||!/^financeos-synthetic-training-v[1-9][0-9]{0,3}$/.test(raw.dataset.schema)||!rec(raw.review)||!hash(raw.review.datasetHash)||
 (Object.hasOwn(raw.review,"reviewHash")&&!hash(raw.review.reviewHash))||raw.review.allExamplesMarkedPass!==true||raw.review.failed!==0||raw.review.pending!==0||raw.review.reviewAuthenticity!=="unverified"||!hash(raw.adapterSha256)||
 (Object.hasOwn(raw,"adapterConfigSha256")&&!hash(raw.adapterConfigSha256))||(raw.baseModelType!=="llama"&&raw.baseModelType!=="qwen2")||!Array.isArray(raw.baseFiles)||raw.baseFiles.length<1||raw.baseFiles.length>128||!rec(raw.configuration)||!rec(raw.hardware))throw Error("Invalid training report");
 const train=split(raw.dataset.train),validation=split(raw.dataset.validation);
 if(raw.review.passed!==train.count+validation.count)throw Error("Review count mismatch");
 const names=new Set<string>();
 const baseFiles=raw.baseFiles.map(f=>{
   if(!rec(f)||!keys(f,["name","sha256"])||typeof f.name!=="string"||!/^[A-Za-z0-9_.-]{1,255}$/.test(f.name)||f.name==="."||f.name===".."||names.has(f.name)||!hash(f.sha256))throw Error("Invalid base file");
   names.add(f.name);return {name:f.name,sha256:f.sha256};
 }).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
 if(!names.has("config.json")||!baseFiles.some(f=>f.name.endsWith(".safetensors")))throw Error("Missing base files");
 const c=raw.configuration,h=raw.hardware;
 if(!int(c.contextLimit,2,8192))throw Error("Invalid context limit");
 // Effective context may be smaller than the requested plan limit.
 const options=parseTrainingPlan({schema:"financeos-training-plan-v1",datasetHash:raw.review.datasetHash,options:{method:c.method,device:c.device,dtype:c.dtype,epochs:c.epochs,rank:c.rank,learningRate:c.learningRate,maxLength:Math.max(256,c.contextLimit),seed:c.seed}}).options;
 if(options.epochs!==m.epochs.length||h.device!==options.device||h.method!==options.method||h.dtype!==options.dtype||h.torch!==m.versions.torch)throw Error("Configuration mismatch");
 if(options.method==="qlora"){
   if(c.targetModules!=="all-linear"||!rec(c.quantization)||c.quantization.type!=="nf4"||c.quantization.bits!==4||c.quantization.doubleQuantization!==true||!version(h.bitsandbytes))throw Error("Invalid QLoRA metadata");
 }else if(JSON.stringify(c.targetModules)!=='["q_proj","v_proj"]'||c.quantization!==null)throw Error("Invalid LoRA metadata");
 const bitsandbytes=options.method==="qlora"?h.bitsandbytes as string:null;
 return {...m,kind:"reviewed" as const,datasetSchema:raw.dataset.schema,datasetHash:raw.review.datasetHash,trainingReviewHash:hash(raw.review.reviewHash)?raw.review.reviewHash:null,train,validation,trainCount:train.count,validationCount:validation.count,adapterSha256:raw.adapterSha256,baseModelType:raw.baseModelType,baseFiles,options,contextLimit:c.contextLimit,bitsandbytes};
}
export type TrainingResult=ReturnType<typeof parseTrainingResult>;
export function comparableTrainingLoss(a:TrainingResult,b:TrainingResult){
 return a.kind==="reviewed"&&b.kind==="reviewed"&&a.datasetHash===b.datasetHash&&a.datasetSchema===b.datasetSchema&&JSON.stringify(a.train)===JSON.stringify(b.train)&&JSON.stringify(a.validation)===JSON.stringify(b.validation)&&
 a.baseModelType===b.baseModelType&&JSON.stringify(a.baseFiles)===JSON.stringify(b.baseFiles)&&a.contextLimit===b.contextLimit&&a.options.method===b.options.method&&a.options.dtype===b.options.dtype&&a.options.device===b.options.device&&JSON.stringify(a.versions)===JSON.stringify(b.versions)&&a.bitsandbytes===b.bitsandbytes;
}
export function trainingLossSummary(r:TrainingResult){
 const final=r.epochs[r.epochs.length-1].validationLoss;
 const best=r.epochs.reduce((a,b)=>b.validationLoss<a.validationLoss?b:a);
 return {final,bestEpoch:best.validationLoss<r.validationLossBefore?best.epoch:0,best:Math.min(best.validationLoss,r.validationLossBefore),change:final-r.validationLossBefore,trainablePct:100*r.trainableParameters/r.totalParameters};
}
