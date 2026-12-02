import {writeCheckpointManifest,normalizeRevision} from "./checkpoint-manifest.mjs";
import {DatabaseSync,backup} from "node:sqlite";
import {lstat,mkdir,mkdtemp,rename,rm} from "node:fs/promises";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";

export async function createUpgradeCheckpoint(dataDir,revisions=null){
 if(revisions){normalizeRevision(revisions.previous);if(!normalizeRevision(revisions.target))throw Error("Target revision is required.");}
 const root=resolve(dataDir),sourcePath=join(root,"financeos.sqlite");
 let info;
 try{info=await lstat(sourcePath);}catch(error){
   if(error.code!=="ENOENT")throw error;
   // An absent main file with residual SQLite journals is not a first install.
   for(const suffix of ["-wal","-shm","-journal"]){
     try{await lstat(sourcePath+suffix);}catch(sidecarError){if(sidecarError.code==="ENOENT")continue;throw sidecarError;}
     throw Error("Database is missing but SQLite sidecars exist; manual recovery required.");
   }
   return null;
 }
 if(!info.isFile()||info.isSymbolicLink())throw Error("Expected a regular FinanceOS SQLite database.");
 const recovery=join(root,"recovery");
 await mkdir(recovery,{recursive:true,mode:0o700});
 const recoveryInfo=await lstat(recovery);
 if(!recoveryInfo.isDirectory()||recoveryInfo.isSymbolicLink())throw Error("Recovery folder must be a regular directory.");
 const dir=await mkdtemp(join(recovery,"pre-upgrade-"));
 const staging=join(dir,"financeos.sqlite.partial"),target=join(dir,"financeos.sqlite");
 let source,verified=false;
 try{
   source=new DatabaseSync(sourcePath,{readOnly:true});
   await backup(source,staging);
   // The checkpoint must be independently usable without a WAL sidecar.
   // Change only the destination journal mode, never the source.
   const copy=new DatabaseSync(staging);
   try{
     const mode=copy.prepare("PRAGMA journal_mode=DELETE").get();
     if(mode?.journal_mode!=="delete")throw Error("SQLite checkpoint could not become standalone.");
     const rows=copy.prepare("PRAGMA integrity_check").all();
     if(rows.length!==1||rows[0].integrity_check!=="ok")throw Error("SQLite checkpoint integrity check failed.");
   }finally{copy.close();}
   await rename(staging,target);
   if(revisions)await writeCheckpointManifest(target,revisions.previous,revisions.target);
   verified=true;
   return target;
 }finally{
   try{source?.close();}finally{if(!verified)await rm(dir,{recursive:true,force:true});}
 }
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
   if(![3,5].includes(process.argv.length)||!process.argv[2]?.trim())throw Error("Usage: node scripts/upgrade-checkpoint.mjs <data-directory> [previous-built-revision-or-unknown target-revision]");
   const revisions=process.argv.length===5?{previous:process.argv[3],target:process.argv[4]}:null;
   const target=await createUpgradeCheckpoint(process.argv[2],revisions);
   console.log(target?"Verified pre-upgrade SQLite checkpoint: "+target:"No existing database; checkpoint not required.");
 }catch{
   console.error("Pre-upgrade checkpoint failed. Check free disk space, database integrity and local file permissions.");
   process.exitCode=1;
 }
}
