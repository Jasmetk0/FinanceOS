// Lossless Float64 little-endian transport; no training or corpus imports.
// Layout: magic[8], metadata length u32 LE, UTF-8 JSON, then ordered
// neural vectors. gzip wraps the entire payload. Original model digests
// remain the authority for the decoded values.
import {gzipSync,gunzipSync} from "node:zlib";
import {createVerifiedSemanticRuntime,loadSemanticRuntimePackage,MAX_COMPRESSED_BYTES,MAX_JSON_BYTES} from "./semantic-runtime-package.mjs";
const magic=Buffer.from("FOSF64V1","ascii");
const vectorKeys=["w1","b1","w2","b2"];
const MAX_METADATA=4*1024*1024;
function unzip(compressed){
 if(!Buffer.isBuffer(compressed)||!compressed.length||compressed.length>MAX_COMPRESSED_BYTES)throw Error("Invalid binary package size or type");
 try{return gunzipSync(compressed,{maxOutputLength:MAX_JSON_BYTES});}
 catch{throw Error("Invalid compressed binary package");}
}
export function convertSemanticRuntimeToBinary(compressed){
 // Offline conversion accepts only an already verified v1 package.
 loadSemanticRuntimePackage(compressed);
 const decoded=JSON.parse(unzip(compressed).toString("utf8"));
 const vectors=[];
 for(const entry of decoded.members){
   if(entry.model.schema!=="financeos-semantic-neural-v1")continue;
   for(const key of vectorKeys){
     const values=entry.model[key],n=Object.keys(values).length;
     const bytes=Buffer.alloc(n*8);
     for(let i=0;i<n;i++)bytes.writeDoubleLE(values[i],i*8);
     vectors.push(bytes);entry.model[key]=n;
   }
 }
 const metadata=Buffer.from(JSON.stringify(decoded),"utf8");
 const length=Buffer.alloc(4);length.writeUInt32LE(metadata.length);
 const size=12+metadata.length+vectors.reduce((n,v)=>n+v.length,0);
 if(metadata.length>MAX_METADATA||size>MAX_JSON_BYTES)throw Error("Binary payload exceeds limit");
 const raw=Buffer.concat([magic,length,metadata,...vectors],size);
 const binary=gzipSync(raw,{level:3});
 if(binary.length>MAX_COMPRESSED_BYTES)throw Error("Binary package exceeds limit");
 return {compressed:binary,rawBytes:raw.length,metadataBytes:metadata.length,weightBytes:size-12-metadata.length};
}
export function loadBinarySemanticRuntimePackage(compressed){
 const raw=unzip(compressed);
 if(raw.length<12||!raw.subarray(0,8).equals(magic))throw Error("Invalid binary magic");
 const size=raw.readUInt32LE(8);
 if(!size||size>MAX_METADATA||12+size>raw.length)throw Error("Invalid binary metadata length");
 let decoded;
 try{decoded=JSON.parse(raw.subarray(12,12+size).toString("utf8"));}
 catch{throw Error("Invalid binary metadata");}
 if(!decoded||!Array.isArray(decoded.members)||decoded.members.length!==8)throw Error("Invalid binary members");
 let offset=12+size;
 for(const entry of decoded.members){
   const model=entry?.model;
   if(!model||typeof model!=="object")throw Error("Invalid binary member");
   if(model.schema!=="financeos-semantic-neural-v1"){
     if(model.schema!=="financeos-semantic-naive-bayes-v1")throw Error("Invalid binary schema");
     continue;
   }
   if(!Array.isArray(model.features)||!Array.isArray(model.classes)||model.hidden!==32||model.classes.length!==34||
      model.features.length<1||model.features.length>20000)throw Error("Invalid binary dimensions");
   const lengths=[model.features.length*model.hidden,model.hidden,model.hidden*model.classes.length,model.classes.length];
   for(const [i,key] of vectorKeys.entries()){
     const n=lengths[i];
     if(model[key]!==n||offset+n*8>raw.length)throw Error("Invalid binary vector length");
     const values=new Float64Array(n);
     for(let j=0;j<n;j++){
       const value=raw.readDoubleLE(offset);offset+=8;
       if(!Number.isFinite(value))throw Error("Nonfinite binary weight");
       values[j]=value;
     }
     model[key]=values;
   }
 }
 if(offset!==raw.length)throw Error("Unexpected trailing binary bytes");
 return createVerifiedSemanticRuntime(decoded,compressed,true);
}
