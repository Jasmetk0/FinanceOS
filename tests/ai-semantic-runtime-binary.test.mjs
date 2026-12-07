import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {gzipSync,gunzipSync} from "node:zlib";
import {exportSemanticRuntimePackage} from "../scripts/export-ai-semantic-runtime-package.mjs";
import {loadSemanticRuntimePackage,semanticBinaryModelHash,MAX_COMPRESSED_BYTES} from "../training/semantic-runtime-package.mjs";
import {convertSemanticRuntimeToBinary,loadBinarySemanticRuntimePackage} from "../training/semantic-runtime-binary.mjs";
import {buildSemanticDiversityCorpus} from "../scripts/export-ai-semantic-diversity-corpus.mjs";
test("bounded canonical digest agrees with original indexed Float64 JSON representation",()=>{
 for(const vector of [new Float64Array(),Float64Array.of(0,-0,1.5,-1e-200,Number.MAX_VALUE),Float64Array.from({length:5001},(_,i)=>Math.sin(i))]){
   const model={schema:"toy",weights:vector,features:["abc","def"],deployable:false};
   assert.equal(semanticBinaryModelHash(model),createHash("sha256").update(JSON.stringify(model)).digest("hex"));
 }
 assert.throws(()=>semanticBinaryModelHash({w:Float64Array.of(NaN)}),/Nonfinite/);
});
test("binary loader fails closed on malformed transport and bounds",()=>{
 for(const x of [null,Buffer.alloc(0),Buffer.alloc(MAX_COMPRESSED_BYTES+1),Buffer.from("not gzip"),gzipSync(Buffer.from("FOSF64V1")),gzipSync(Buffer.from("wrong magic and payload"))]){
   assert.throws(()=>loadBinarySemanticRuntimePackage(x));
 }
 const raw=Buffer.alloc(12);raw.write("FOSF64V1");raw.writeUInt32LE(0xffffffff,8);
 assert.throws(()=>loadBinarySemanticRuntimePackage(gzipSync(raw)),/metadata length/);
});
test("actual locked models preserve complete validation predictions and reject altered or truncated binary data",()=>{
 const source=exportSemanticRuntimePackage().compressed;
 const original=loadSemanticRuntimePackage(source);
 const converted=convertSemanticRuntimeToBinary(source);
 const runtime=loadBinarySemanticRuntimePackage(converted.compressed);
 assert.equal(runtime.metadata.transport,"binary-f64-le-v1");
 assert.equal(runtime.metadata.modelIdentitiesVerified,true);assert.equal(runtime.metadata.retrainingPerformed,false);
 assert.equal(runtime.metadata.protocolSha256,original.metadata.protocolSha256);
 assert.equal(runtime.metadata.members,8);assert.equal(runtime.metadata.deployable,false);
 assert.equal(converted.rawBytes,12+converted.metadataBytes+converted.weightBytes);
 const validation=buildSemanticDiversityCorpus().filter(r=>r.split==="validation");
 for(const q of [...validation.map(r=>r.question),"999999999"]){
   assert.deepEqual(runtime.reference(q),original.reference(q),q);
   assert.deepEqual(runtime.conservative(q),original.conservative(q),q);
 }
 const raw=gunzipSync(converted.compressed);
 assert.equal(raw.length,converted.rawBytes);
 const offset=12+raw.readUInt32LE(8);
 const changed=Buffer.from(raw);changed.writeDoubleLE(changed.readDoubleLE(offset)+1,offset);
 assert.throws(()=>loadBinarySemanticRuntimePackage(gzipSync(changed)),/Runtime member identity mismatch/);
 const nonfinite=Buffer.from(raw);nonfinite.writeDoubleLE(Infinity,offset);
 assert.throws(()=>loadBinarySemanticRuntimePackage(gzipSync(nonfinite)),/Nonfinite/);
 assert.throws(()=>loadBinarySemanticRuntimePackage(gzipSync(raw.subarray(0,-1))),/vector length/);
 assert.throws(()=>loadBinarySemanticRuntimePackage(gzipSync(Buffer.concat([raw,Buffer.from([0])]))),/trailing/);
 assert.throws(()=>convertSemanticRuntimeToBinary(converted.compressed));
});
