// Offline packaging command; training is intentionally separate from loading.
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
import {writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {buildSemanticDiversityCorpus,buildSemanticDiversityManifest} from "./export-ai-semantic-diversity-corpus.mjs";
import {neuralRegularizationConfigs} from "./experiment-ai-semantic-neural-regularization.mjs";
import {fitSemanticNeural} from "../training/semantic-neural.mjs";
import {fitSemanticClassifier} from "../training/semantic-classifier.mjs";
import {semanticEvaluationProtocol as protocol} from "../training/semantic-evaluation-protocol.mjs";
import {assertLockedSemanticManifest,assertLockedSemanticModel} from "./verify-ai-semantic-evaluation-lock.mjs";
import {semanticRuntimeHeader,MAX_JSON_BYTES,MAX_COMPRESSED_BYTES} from "../training/semantic-runtime-package.mjs";
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function exportSemanticRuntimePackage(){
 assertLockedSemanticManifest(buildSemanticDiversityManifest());
 const train=buildSemanticDiversityCorpus().filter(r=>r.split==="train");
 if(hash(train)!==protocol.trainSha256)throw Error("Locked training rows changed");
 const header=semanticRuntimeHeader(),configs=new Map(neuralRegularizationConfigs().map(x=>[x.id,x.config]));
 const members=header.memberIds.map(id=>{
   const model=configs.has(id)?fitSemanticNeural(train,configs.get(id)).model:fitSemanticClassifier(train,id.slice("bayes-".length));
   assertLockedSemanticModel(id,model);
   return {id,model};
 });
 const raw=Buffer.from(JSON.stringify({header,members}),"utf8");
 if(raw.length>MAX_JSON_BYTES)throw Error("Runtime JSON exceeds size limit");
 const compressed=gzipSync(raw,{level:3});
 if(compressed.length>MAX_COMPRESSED_BYTES)throw Error("Runtime package exceeds size limit");
 return {compressed,metadata:{schema:"financeos-semantic-runtime-export-v1",protocolSha256:header.protocolSha256,
   jsonBytes:raw.length,compressedBytes:compressed.length,compressedSha256:createHash("sha256").update(compressed).digest("hex"),
   members:members.length,trainingRows:train.length,testEvaluated:false,deployable:false,executionAuthorized:false}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [flag,path,...rest]=process.argv.slice(2);
 if(flag!=="--synthetic-research-only"||!path||rest.length){
   console.error("Usage: node scripts/export-ai-semantic-runtime-package.mjs --synthetic-research-only new-package.json.gz");process.exitCode=2;
 }else{
   const {compressed,metadata}=exportSemanticRuntimePackage();
   writeFileSync(path,compressed,{flag:"wx",mode:0o600});
   console.log(JSON.stringify(metadata,null,2));
 }
}
