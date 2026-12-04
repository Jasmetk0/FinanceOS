import {parseTrainingResult} from "./ai-training-results.ts";
export const MAX_FILE_CHECK_BYTES=1024*1024;
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
// Order-independent JSON identity comparison (not a signature).
function canonical(v:unknown):string{
 if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";
 if(rec(v))return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",")+"}";
 return JSON.stringify(v)??"null";
}
export function inspectModelFileCheck(raw:unknown,trainingReport:unknown){
 if(!rec(raw)||Object.keys(raw).length!==8||!["schema","trainingReport","observedBaseFiles","observedAdapterSha256","observedAdapterConfigSha256","configMatch","modelLoaded","deployable"].every(k=>Object.hasOwn(raw,k))||
 raw.schema!=="financeos-model-file-check-v1"||raw.modelLoaded!==false||raw.deployable!==false||
 new TextEncoder().encode(JSON.stringify(raw)).length>MAX_FILE_CHECK_BYTES||!rec(trainingReport)||canonical(raw.trainingReport)!==canonical(trainingReport))throw Error("Wrong file check");
 const run=parseTrainingResult(trainingReport);
 if(run.kind!=="reviewed"||!Array.isArray(raw.observedBaseFiles)||raw.observedBaseFiles.length!==run.baseFiles.length||
 !hash(raw.observedAdapterSha256)||raw.observedAdapterSha256!==run.adapterSha256||!hash(raw.observedAdapterConfigSha256))throw Error("Invalid file observations");
 const observed=raw.observedBaseFiles.map(f=>{
   if(!rec(f)||Object.keys(f).length!==2||typeof f.name!=="string"||!hash(f.sha256))throw Error("Invalid file observation");
   return {name:f.name,sha256:f.sha256};
 }).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
 if(canonical(observed)!==canonical(run.baseFiles))throw Error("Base identities mismatch");
 const hasConfig=Object.hasOwn(trainingReport,"adapterConfigSha256");
 if(hasConfig?(raw.configMatch!=="matched"||raw.observedAdapterConfigSha256!==trainingReport.adapterConfigSha256):raw.configMatch!=="legacy-unbound")throw Error("Configuration identity mismatch");
 return {baseFileCount:observed.length,adapterSha256:run.adapterSha256,adapterConfigSha256:raw.observedAdapterConfigSha256,configMatch:hasConfig?"matched" as const:"legacy-unbound" as const,authenticated:false,deployable:false};
}
