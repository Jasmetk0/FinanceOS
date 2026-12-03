import {constants} from "node:fs";
import {copyFile,lstat,mkdtemp,readdir,rm} from "node:fs/promises";
import {basename,dirname,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {inspectCheckpoint} from "./inspect-checkpoint.mjs";

/** Rehearsal only: no active database or master key is touched. */
export async function createRecoveryRehearsal(input){
 const source=resolve(input),sourceDir=dirname(source),recovery=dirname(sourceDir);
 if(basename(recovery)!=="recovery"||!basename(sourceDir).startsWith("pre-upgrade-"))
   throw Error("Select an original pre-upgrade checkpoint inside the recovery folder.");
 for(const folder of [recovery,sourceDir]){
   const info=await lstat(folder);
   if(!info.isDirectory()||info.isSymbolicLink())throw Error("Recovery folders must be regular directories.");
 }
 const original=await inspectCheckpoint(source);
 const directory=await mkdtemp(join(recovery,"recovery-rehearsal-"));
 const file=join(directory,"financeos.sqlite");
 let success=false;
 try{
   await copyFile(source,file,constants.COPYFILE_EXCL);
   const copied=await inspectCheckpoint(file);
   const unchanged=await inspectCheckpoint(source);
   if(copied.sha256!==original.sha256||unchanged.sha256!==original.sha256)
     throw Error("Checkpoint changed during rehearsal.");
   const names=await readdir(directory);
   if(names.length!==1||names[0]!=="financeos.sqlite")throw Error("Unexpected rehearsal files.");
   success=true;
   return {directory,file,sha256:copied.sha256,foreignKeys:copied.foreignKeys,counts:copied.counts};
 }finally{if(!success)await rm(directory,{recursive:true,force:true});}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
   if(process.argv.length!==3)throw Error("Usage: node scripts/recovery-rehearsal.mjs <checkpoint-file>");
   const result=await createRecoveryRehearsal(process.argv[2]);
   console.log(JSON.stringify(result,null,2));
   console.log("Verified private rehearsal copy. No database was restored and no keys were copied.");
 }catch{
   console.error("Recovery rehearsal failed. Verify the original checkpoint, directory permissions and free space.");
   process.exitCode=1;
 }
}
