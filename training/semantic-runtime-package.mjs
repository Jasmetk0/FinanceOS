// Inference-only package loader. No corpus, training or evaluation imports.
// A pinned model digest authenticates identity relative to this code,
// not a publisher signature or authorization.
import {createHash} from "node:crypto";
import {gunzipSync} from "node:zlib";
import {semanticEvaluationProtocol as protocol,lockedModelHashes} from "./semantic-evaluation-protocol.mjs";
import {createSemanticNeuralPredictor} from "./semantic-neural.mjs";
import {createSemanticClassifier} from "./semantic-classifier.mjs";
import {fuseSemanticRanks,selectEnsembleCandidate} from "./semantic-ensemble.mjs";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export const MAX_COMPRESSED_BYTES=32*1024*1024;
export const MAX_JSON_BYTES=64*1024*1024;
export const LOCKED_PROTOCOL_SHA256="bb70783fe011c31a91dcece1f6064a99859c9368de7232ae0e2acf0a284a6cc2";
export function semanticRuntimeHeader(){
 if(hash({protocol,lockedModelHashes})!==LOCKED_PROTOCOL_SHA256)throw Error("Runtime protocol changed");
 return {schema:"financeos-semantic-runtime-package-v1",protocolSha256:LOCKED_PROTOCOL_SHA256,datasetSha256:protocol.datasetSha256,
   trainSha256:protocol.trainSha256,memberIds:[...protocol.candidates[1].members],syntheticOnly:true,deployable:false,executionAuthorized:false};
}
function hydrateVector(raw,n){
 if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length!==n)throw Error("Invalid neural vector");
 const vector=new Float64Array(n);
 for(let i=0;i<n;i++){
   if(!Object.hasOwn(raw,String(i))||!Number.isFinite(raw[i]))throw Error("Invalid neural weight");
   vector[i]=raw[i];
 }
 return vector;
}
// Reproduce JSON.stringify's original indexed-object representation in
// bounded chunks. Binary weights never need a giant intermediate JSON
// object/string merely to verify their previously locked identity.
export function semanticBinaryModelHash(model){
 const h=createHash("sha256");
 h.update("{");
 for(const [i,key] of Object.keys(model).entries()){
   if(i)h.update(",");
   h.update(JSON.stringify(key)+":");
   const value=model[key];
   if(value instanceof Float64Array){
     h.update("{");
     let parts=[];
     for(let j=0;j<value.length;j++){
       if(!Number.isFinite(value[j]))throw Error("Nonfinite binary weight");
       parts.push((j?",":"")+JSON.stringify(String(j))+":"+JSON.stringify(value[j]));
       if(parts.length===2048){h.update(parts.join(""));parts=[];}
     }
     if(parts.length)h.update(parts.join(""));
     h.update("}");
   }else h.update(JSON.stringify(value));
 }
 h.update("}");
 return h.digest("hex");
}
function hydrateModel(id,raw,binary=false){
 // Check serialized original representation BEFORE hydration. This pins
 // all feature names, class order, parameters and learned values.
 if(!Object.hasOwn(lockedModelHashes,id)||(binary?semanticBinaryModelHash(raw):hash(raw))!==lockedModelHashes[id])throw Error("Runtime member identity mismatch: "+id);
 if(raw.schema==="financeos-semantic-neural-v1"){
   const {hidden,features,classes}=raw;
   if(binary){
     for(const [key,n] of [["w1",features.length*hidden],["b1",hidden],["w2",hidden*classes.length],["b2",classes.length]])
       if(!(raw[key] instanceof Float64Array)||raw[key].length!==n)throw Error("Invalid binary neural vector");
     return raw;
   }
   return {...raw,w1:hydrateVector(raw.w1,features.length*hidden),b1:hydrateVector(raw.b1,hidden),
     w2:hydrateVector(raw.w2,hidden*classes.length),b2:hydrateVector(raw.b2,classes.length)};
 }
 if(raw.schema!=="financeos-semantic-naive-bayes-v1")throw Error("Invalid runtime member schema");
 return raw;
}
export function loadSemanticRuntimePackage(compressed){
 if(!Buffer.isBuffer(compressed)||!compressed.length||compressed.length>MAX_COMPRESSED_BYTES)throw Error("Invalid runtime package size or type");
 let decoded;
 try{decoded=JSON.parse(gunzipSync(compressed,{maxOutputLength:MAX_JSON_BYTES}).toString("utf8"));}
 catch{throw Error("Invalid compressed runtime package");}
 return createVerifiedSemanticRuntime(decoded,compressed,false);
}
// Both transports must pass the same pinned header, member and model checks.
export function createVerifiedSemanticRuntime(decoded,compressed,binary=false){
 const header=semanticRuntimeHeader();
 if(!decoded||Object.keys(decoded).sort().join(",")!=="header,members"||JSON.stringify(decoded.header)!==JSON.stringify(header)||
    !Array.isArray(decoded.members)||decoded.members.length!==header.memberIds.length)throw Error("Invalid runtime package header");
 const members=new Map();
 let classes=null;
 for(const [i,entry] of decoded.members.entries()){
   const id=header.memberIds[i];
   if(!entry||Object.keys(entry).sort().join(",")!=="id,model"||entry.id!==id)throw Error("Runtime member order mismatch");
   const model=hydrateModel(id,entry.model,binary);
   if(classes===null)classes=model.classes;
   if(JSON.stringify(classes)!==JSON.stringify(model.classes))throw Error("Runtime class inventory mismatch");
   members.set(id,model.schema==="financeos-semantic-neural-v1"?createSemanticNeuralPredictor(model):createSemanticClassifier(model));
 }
 if(classes.length!==34||!classes.includes("abstain"))throw Error("Runtime class inventory changed");
 return Object.freeze({
   metadata:Object.freeze({schema:"financeos-semantic-runtime-v1",protocolSha256:LOCKED_PROTOCOL_SHA256,
     compressedSha256:createHash("sha256").update(compressed).digest("hex"),compressedBytes:compressed.length,
     ...(binary?{transport:"binary-f64-le-v1"}:{}),members:members.size,modelIdentitiesVerified:true,retrainingPerformed:false,deployable:false,executionAuthorized:false}),
   reference(question){
     const result=members.get(protocol.candidates[0].members[0])(question);
     return {candidate:result.candidate,ranking:result.ranking};
   },
   conservative(question){
     const fusion=fuseSemanticRanks(protocol.candidates[1].members.map(id=>members.get(id)(question)),classes);
     return {...selectEnsembleCandidate(fusion,protocol.candidates[1].policy),ranking:fusion.ranking};
   }
 });
}
