import {DatabaseSync} from "node:sqlite";
import {checkpointHash,readCheckpointManifest} from "./checkpoint-manifest.mjs";
import {lstat,open} from "node:fs/promises";
import {basename,dirname,resolve} from "node:path";
import {pathToFileURL} from "node:url";

const requiredTables=["accounts","assets","holdings","transactions","snapshots","connections"];
async function exists(path){
 try{await lstat(path);return true;}catch(error){if(error.code==="ENOENT")return false;throw error;}
}
// Reject WAL-format files before SQLite opens them: even a read-only
// SQLite connection can create WAL/SHM sidecars in a writable directory.
async function assertStandaloneHeader(file){
 const handle=await open(file,"r");
 try{
   const header=Buffer.alloc(100);
   const {bytesRead}=await handle.read(header,0,header.length,0);
   if(bytesRead!==100||header.subarray(0,16).toString("ascii")!=="SQLite format 3\0")
     throw Error("Invalid SQLite checkpoint header.");
   if(header[18]!==1||header[19]!==1)
     throw Error("Checkpoint must use standalone rollback journal format, not WAL.");
 }finally{await handle.close();}
}
export async function inspectCheckpoint(input){
 const file=resolve(input);
 if(basename(file)!=="financeos.sqlite"||!/^(?:pre-upgrade-|recovery-rehearsal-)/.test(basename(dirname(file))))
   throw Error("Select financeos.sqlite inside a pre-upgrade or recovery-rehearsal folder.");
 const directory=await lstat(dirname(file));
 if(!directory.isDirectory()||directory.isSymbolicLink())throw Error("Checkpoint directory must be a regular directory.");
 const info=await lstat(file);
 if(!info.isFile()||info.isSymbolicLink())throw Error("Checkpoint must be a regular file.");
 for(const suffix of ["-wal","-shm","-journal"])
   if(await exists(file+suffix))throw Error("Checkpoint has unexpected SQLite sidecars; inspect a standalone copy.");
 await assertStandaloneHeader(file);
 const before=await checkpointHash(file);
 const db=new DatabaseSync(file,{readOnly:true});
 let counts,journalMode,userVersion;
 try{
   journalMode=db.prepare("PRAGMA journal_mode").get().journal_mode;
   if(journalMode==="wal")throw Error("Checkpoint uses WAL mode; standalone verification is unavailable.");
   const integrity=db.prepare("PRAGMA integrity_check").all();
   if(integrity.length!==1||integrity[0].integrity_check!=="ok")throw Error("Checkpoint integrity check failed.");
   // integrity_check does not cover declared foreign keys. Stop on the first
   // violation without exposing table names, row identifiers or private data.
   if(db.prepare("PRAGMA foreign_key_check").get()!==undefined)
     throw Error("Checkpoint foreign key check failed.");
   const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row=>row.name));
   if(requiredTables.some(name=>!tables.has(name)))throw Error("Checkpoint is missing required FinanceOS tables.");
   counts=Object.fromEntries(requiredTables.map(name=>[name,db.prepare("SELECT COUNT(*) AS n FROM "+name).get().n]));
   userVersion=db.prepare("PRAGMA user_version").get().user_version;
 }finally{db.close();}
 const after=await checkpointHash(file);
 if(before!==after)throw Error("Checkpoint changed during verification.");
 const manifest=await readCheckpointManifest(file,after,info.size);
 return {format:"financeos-checkpoint-inspection-v1",integrity:"ok",foreignKeys:"ok",standalone:true,sha256:after,bytes:info.size,journalMode,userVersion,counts,manifest};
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
