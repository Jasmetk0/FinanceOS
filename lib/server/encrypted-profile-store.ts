import fs from "node:fs";
import {createHash,randomBytes} from "node:crypto";
export class ProfileRevisionConflict extends Error{}
type Codec<T>={encrypt:(v:T,create:boolean)=>string;decrypt:(v:string)=>unknown};
export type EncryptedProfileState<T>={revision:string|null;value:T};
/** Atomic encrypted replacement, with compare-and-replace inside a single
 * local server process. Never writes plaintext. No multi-process lock. */
export function createEncryptedProfileStore<T>(file:string,codec:Codec<T>,parse:(v:unknown)=>T|null,empty:()=>T,maxBytes:number){
 function read():EncryptedProfileState<T>{
   let stat:fs.Stats;
   try{stat=fs.lstatSync(file);}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return {revision:null,value:empty()};throw e;}
   if(!stat.isFile()||stat.isSymbolicLink()||stat.size>maxBytes)throw Error("Invalid encrypted profile file");
   const encrypted=fs.readFileSync(file,"utf8");
   if(Buffer.byteLength(encrypted)>maxBytes)throw Error("Encrypted profile too large");
   const value=parse(codec.decrypt(encrypted));
   if(value===null)throw Error("Invalid encrypted profile");
   return {revision:createHash("sha256").update(encrypted).digest("hex"),value};
 }
 function save(expected:string|null,raw:unknown):EncryptedProfileState<T>{
   const value=parse(raw);if(value===null)throw Error("Invalid profile");
   const current=read();if(current.revision!==expected)throw new ProfileRevisionConflict();
   const encrypted=codec.encrypt(value,current.revision===null);
   if(Buffer.byteLength(encrypted)>maxBytes)throw Error("Encrypted profile too large");
   const temp=file+"."+randomBytes(16).toString("hex")+".tmp";
   let fd:number|undefined,created=false;
   try{
     fd=fs.openSync(temp,"wx",0o600);created=true;
     fs.writeFileSync(fd,encrypted,"utf8");fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
     fs.renameSync(temp,file);created=false;
   }finally{if(fd!==undefined)fs.closeSync(fd);if(created)fs.unlinkSync(temp);}
   return {revision:createHash("sha256").update(encrypted).digest("hex"),value};
 }
 function clear(expected:string|null):EncryptedProfileState<T>{
   const current=read();if(current.revision!==expected)throw new ProfileRevisionConflict();
   if(current.revision!==null)fs.unlinkSync(file);
   return {revision:null,value:empty()};
 }
 return {read,save,clear};
}
