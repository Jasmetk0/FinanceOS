import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {lstat,readFile,writeFile} from "node:fs/promises";
import {dirname,join} from "node:path";

export async function checkpointHash(file){
 const hash=createHash("sha256");
 for await(const chunk of createReadStream(file))hash.update(chunk);
 return hash.digest("hex");
}
export function normalizeRevision(value){
 if(value===null||value===""||value==="unknown")return null;
 if(typeof value!=="string"||! /^[a-f0-9]{40}$/.test(value))throw Error("Invalid checkpoint revision.");
 return value;
}
export async function writeCheckpointManifest(file,sourceRevision,targetRevision){
 const manifest={
   format:"financeos-checkpoint-manifest-v1",
   createdAt:new Date().toISOString(),
   previousBuiltRevision:normalizeRevision(sourceRevision),
   requestedRevision:normalizeRevision(targetRevision),
   sha256:await checkpointHash(file),
   bytes:(await lstat(file)).size,
 };
 if(!manifest.requestedRevision)throw Error("Target revision is required.");
 await writeFile(join(dirname(file),"checkpoint.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx",mode:0o600});
 return manifest;
}
export async function readCheckpointManifest(file,sha256,bytes){
 const path=join(dirname(file),"checkpoint.json");
 let info;
 try{info=await lstat(path);}catch(error){if(error.code==="ENOENT")return null;throw error;}
 if(!info.isFile()||info.isSymbolicLink()||info.size>16384)throw Error("Invalid checkpoint manifest.");
 const m=JSON.parse(await readFile(path,"utf8"));
 if(!m||m.format!=="financeos-checkpoint-manifest-v1"||m.sha256!==sha256||m.bytes!==bytes||
   typeof m.createdAt!=="string"||!Number.isFinite(Date.parse(m.createdAt))||
   normalizeRevision(m.previousBuiltRevision)!==m.previousBuiltRevision||
   !normalizeRevision(m.requestedRevision))throw Error("Checkpoint manifest verification failed.");
 return {format:m.format,createdAt:m.createdAt,previousBuiltRevision:m.previousBuiltRevision,requestedRevision:m.requestedRevision,sha256:m.sha256,bytes:m.bytes};
}
