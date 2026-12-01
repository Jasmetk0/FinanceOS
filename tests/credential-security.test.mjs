import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import {join,dirname} from "node:path";
import {randomBytes} from "node:crypto";
import {loadMasterKey,publishKeyFile,windowsDpapi} from "../lib/server/master-key-store.ts";
import {encryptCredentialEnvelope,parseCredentialEnvelope,decryptCredentialEnvelope} from "../lib/server/credential-envelope.ts";
function fixture(t){
 const dir=fs.mkdtempSync(join(os.tmpdir(),"financeos-key-test-"));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return {rawPath:join(dir,"master.key"),protectedPath:join(dir,"master.key.dpapi"),protection:null,allowCreate:true};
}
const fake={protect:key=>Buffer.concat([Buffer.from("fake:"),key]),unprotect:payload=>payload.subarray(5)};
test("AES GCM v1 strict envelope, random IV, wrong key and tampered tag rejected",()=>{
 const key=randomBytes(32),value={apiKey:"synthetic",apiSecret:"synthetic-secret"};
 const one=encryptCredentialEnvelope(value,key),two=encryptCredentialEnvelope(value,key);
 assert.notEqual(one,two);assert.deepEqual(decryptCredentialEnvelope(parseCredentialEnvelope(one),key),value);
 assert.throws(()=>decryptCredentialEnvelope(parseCredentialEnvelope(one),randomBytes(32)),/authenticated/);
 const parts=one.split(":");const tag=Buffer.from(parts[2],"base64");tag[0]^=1;parts[2]=tag.toString("base64");
 assert.throws(()=>decryptCredentialEnvelope(parseCredentialEnvelope(parts.join(":")),key),/authenticated/);
 for(const malformed of [one+":extra",one.replace(/^v1/,"v2"),"v1:AA==:AA==:AA==",one.replace(/:([^:]+):/,": $1:")])assert.throws(()=>parseCredentialEnvelope(malformed));
});
test("missing existing key fails closed, publication cannot replace winner",t=>{
 const o=fixture(t);
 assert.throws(()=>loadMasterKey({...o,allowCreate:false}),/missing/);
 assert.equal(fs.existsSync(o.rawPath),false);
 const first=loadMasterKey(o);assert.equal(first.length,32);
 assert.equal(publishKeyFile(o.rawPath,randomBytes(32)),false);
 assert.deepEqual(loadMasterKey(o),first);
 assert.equal(fs.readdirSync(dirname(o.rawPath)).length,1);
 fs.writeFileSync(o.rawPath,Buffer.alloc(1));assert.throws(()=>loadMasterKey(o),/invalid length/);
});
test("legacy migration verifies round trip, never overwrites conflicting key",t=>{
 const o=fixture(t),key=randomBytes(32);publishKeyFile(o.rawPath,key);
 assert.throws(()=>loadMasterKey({...o,protection:{...fake,protect:()=>{throw Error("DPAPI unavailable");}}}));
 assert.deepEqual(fs.readFileSync(o.rawPath),key);assert.equal(fs.existsSync(o.protectedPath),false);
 assert.throws(()=>loadMasterKey({...o,protection:{...fake,unprotect:()=>randomBytes(32)}}),/verification/);
 assert.equal(fs.existsSync(o.protectedPath),false);assert.deepEqual(fs.readFileSync(o.rawPath),key);
 assert.deepEqual(loadMasterKey({...o,protection:fake}),key);assert.equal(fs.existsSync(o.rawPath),false);
 publishKeyFile(o.rawPath,randomBytes(32));
 assert.throws(()=>loadMasterKey({...o,protection:fake}),/Conflicting/);
 assert.equal(fs.existsSync(o.rawPath),true);
});
test("new Windows protection failure never creates a plaintext fallback",t=>{
 const o=fixture(t);
 assert.throws(()=>loadMasterKey({...o,protection:{...fake,protect:()=>{throw Error("unavailable");}}}));
 assert.equal(fs.existsSync(o.rawPath),false);assert.equal(fs.existsSync(o.protectedPath),false);
});
test("real Windows DPAPI protects and reloads a synthetic key", {skip:process.platform!=="win32"},t=>{
 const o={...fixture(t),protection:windowsDpapi};
 const key=loadMasterKey(o);
 assert.equal(fs.existsSync(o.rawPath),false);
 assert.notDeepEqual(fs.readFileSync(o.protectedPath),key);
 const stored=fs.readFileSync(o.protectedPath,"utf8");
 assert.equal(Buffer.from(stored,"base64").toString("base64"),stored);
 // Existing Windows versions wrote UTF-8 Base64 DPAPI payloads as well.
 assert.deepEqual(windowsDpapi.unprotect(Buffer.from(stored+"\n")),key);
 assert.deepEqual(loadMasterKey({...o,allowCreate:false}),key);
});
