import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {lstat} from "node:fs/promises";
import {basename,dirname,resolve} from "node:path";
import {pathToFileURL} from "node:url";

const requiredTables=["accounts","assets","holdings","transactions","snapshots","connections"];
async function exists(path){
 try{await lstat(path);return true;}catch(error){if(error.code==="ENOENT")return false;throw error;}
}
async function fingerprint(path){
 const hash=createHash("sha256");
 for await(const chunk of createReadStream(path))hash.update(chunk);
 return hash.digest("hex");
}
export async function inspectCheckpoint(input){
 const file=resolve(input);
 if(basename(file)!=="financeos.sqlite"||!/^(?:pre-upgrade-|recovery-rehearsal-)/.test(basename(dirname(file))))
   throw Error("Select financeos.sqlite inside a pre-upgrade or recovery-rehearsal folder.");
 const info=await lstat(file);
 if(!info.isFile()||info.isSymbolicLink())throw Error("Checkpoint must be a regular file.");
 for(const suffix of ["-wal","-shm","-journal"])
   if(await exists(file+suffix))throw Error("Checkpoint has unexpected SQLite sidecars; inspect a standalone copy.");
 const before=await fingerprint(file);
 const db=new DatabaseSync(file,{readOnly:true});
 let counts,journalMode,userVersion;
 try{
   journalMode=db.prepare("PRAGMA journal_mode").get().journal_mode;
   if(journalMode==="wal")throw Error("Checkpoint uses WAL mode; standalone verification is unavailable.");
   const integrity=db.prepare("PRAGMA integrity_check").all();
   if(integrity.length!==1||integrity[0].integrity_check!=="ok")throw Error("Checkpoint integrity check failed.");
   const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row=>row.name));
   if(requiredTables.some(name=>!tables.has(name)))throw Error("Checkpoint is missing required FinanceOS tables.");
   counts=Object.fromEntries(requiredTables.map(name=>[name,db.prepare("SELECT COUNT(*) AS n FROM "+name).get().n]));
   userVersion=db.prepare("PRAGMA user_version").get().user_version;
 }finally{db.close();}
 const after=await fingerprint(file);
 if(before!==after)throw Error("Checkpoint changed during verification.");
 return {format:"financeos-checkpoint-inspection-v1",integrity:"ok",standalone:true,sha256:after,bytes:info.size,journalMode,userVersion,counts};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
   if(process.argv.length!==3)throw Error("Usage: node scripts/inspect-checkpoint.mjs <checkpoint-file>");
   console.log(JSON.stringify(await inspectCheckpoint(process.argv[2]),null,2));
 }catch{
   console.error("Checkpoint verification failed. Select an intact standalone FinanceOS checkpoint or rehearsal copy.");
   process.exitCode=1;
 }
}
