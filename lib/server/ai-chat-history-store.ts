import fs from "node:fs";
import {createHash,randomBytes} from "node:crypto";
import {AI_CHAT_HISTORY_SCHEMA,MAX_CHAT_HISTORY_BYTES,parseChatHistory,type ChatHistory,type ChatHistoryState} from "../shared/ai-chat-history.ts";
const MAX_ENVELOPE_BYTES=2*MAX_CHAT_HISTORY_BYTES;
export class ChatHistoryConflict extends Error{}
type Codec={encrypt:(v:ChatHistory,create:boolean)=>string;decrypt:(v:string)=>unknown};
/** Synchronous compare-and-replace within one local server process.
 * Atomic same-directory replacement; no plaintext temp file. */
export function createChatHistoryStore(file:string,codec:Codec){
 function read():ChatHistoryState{
   let stat:fs.Stats;
   try{stat=fs.lstatSync(file);}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return {revision:null,history:{schema:AI_CHAT_HISTORY_SCHEMA,threads:[]}};throw e;}
   if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_ENVELOPE_BYTES)throw Error("Invalid history file");
   const encrypted=fs.readFileSync(file,"utf8");
   if(Buffer.byteLength(encrypted)>MAX_ENVELOPE_BYTES)throw Error("History too large");
   const history=parseChatHistory(codec.decrypt(encrypted));
   if(!history)throw Error("Invalid history");
   return {revision:createHash("sha256").update(encrypted).digest("hex"),history};
 }
 function save(expected:string|null,raw:unknown):ChatHistoryState{
   const history=parseChatHistory(raw);if(!history)throw Error("Invalid history");
   const current=read();if(current.revision!==expected)throw new ChatHistoryConflict();
   const encrypted=codec.encrypt(history,current.revision===null);
   if(Buffer.byteLength(encrypted)>MAX_ENVELOPE_BYTES)throw Error("History too large");
   const temp=file+"."+randomBytes(16).toString("hex")+".tmp";
   let fd:number|undefined,created=false;
   try{
     fd=fs.openSync(temp,"wx",0o600);created=true;
     fs.writeFileSync(fd,encrypted,"utf8");fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
     fs.renameSync(temp,file);created=false;
   }finally{if(fd!==undefined)fs.closeSync(fd);if(created)fs.unlinkSync(temp);}
   return {revision:createHash("sha256").update(encrypted).digest("hex"),history};
 }
 function clear(expected:string|null){
   const current=read();if(current.revision!==expected)throw new ChatHistoryConflict();
   if(current.revision!==null)fs.unlinkSync(file);
   return {revision:null,history:{schema:AI_CHAT_HISTORY_SCHEMA,threads:[]}} as ChatHistoryState;
 }
 return {read,save,clear};
}
