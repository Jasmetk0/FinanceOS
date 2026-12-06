import {writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {readSemanticRuntimeBytes} from "./load-ai-semantic-runtime-package.mjs";
import {convertSemanticRuntimeToBinary,loadBinarySemanticRuntimePackage} from "../training/semantic-runtime-binary.mjs";
export function exportBinarySemanticRuntime(source){
 const original=readSemanticRuntimeBytes(source);
 const converted=convertSemanticRuntimeToBinary(original);
 const verified=loadBinarySemanticRuntimePackage(converted.compressed);
 return {compressed:converted.compressed,metadata:{schema:"financeos-semantic-binary-export-v1",
   sourceBytes:original.length,sourceSha256:createHash("sha256").update(original).digest("hex"),
   compressedBytes:converted.compressed.length,rawBytes:converted.rawBytes,metadataBytes:converted.metadataBytes,
   weightBytes:converted.weightBytes,compressedSha256:verified.metadata.compressedSha256,
   protocolSha256:verified.metadata.protocolSha256,modelIdentitiesVerified:true,retrainingPerformed:false,deployable:false}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [flag,source,target,...rest]=process.argv.slice(2);
 if(flag!=="--synthetic-research-only"||!source||!target||rest.length){
   console.error("Usage: node scripts/convert-ai-semantic-runtime-binary.mjs --synthetic-research-only source.json.gz new-target.f64.gz");process.exitCode=2;
 }else{
   const {compressed,metadata}=exportBinarySemanticRuntime(source);
   writeFileSync(target,compressed,{flag:"wx",mode:0o600});
   console.log(JSON.stringify(metadata,null,2));
 }
}
