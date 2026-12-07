import path from "node:path";
import {localOnly} from "@/lib/server/local-only";
import {getFinanceOsDataDir} from "@/lib/server/paths";
import {isPreviewMode} from "@/lib/server/preview-policy";
import {loadMasterKey,windowsDpapi} from "@/lib/server/master-key-store";
import {encryptCredentialEnvelope,decryptCredentialEnvelope,parseCredentialEnvelope} from "@/lib/server/credential-envelope";
import {createChatHistoryStore,ChatHistoryConflict} from "@/lib/server/ai-chat-history-store";
import {MAX_CHAT_HISTORY_BYTES,validHistoryRevision,parseChatHistory} from "@/lib/shared/ai-chat-history";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
function gate(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 if(isPreviewMode())return Response.json({error:"Historie AI je v Preview zakázaná."},{status:403,headers});
 if(new URL(request.url).search)return Response.json({error:"Neplatný požadavek."},{status:400,headers});
 return null;
}
function store(){
 const dir=getFinanceOsDataDir();
 // Dedicated history key, never create or replace broker credential keys.
 const key=(allowCreate:boolean)=>loadMasterKey({rawPath:path.join(dir,"ai-history.key"),protectedPath:path.join(dir,"ai-history.key.dpapi"),protection:process.platform==="win32"?windowsDpapi:null,allowCreate});
 return createChatHistoryStore(path.join(dir,"ai-history.enc"),{
   encrypt:(v,create)=>encryptCredentialEnvelope(v,key(create)),
   decrypt:v=>decryptCredentialEnvelope(parseCredentialEnvelope(v),key(false))
 });
}
async function body(request:Request){
 if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")throw Error("Invalid body");
 const reader=request.body?.getReader();if(!reader)throw Error("Missing body");
 const decoder=new TextDecoder("utf-8",{fatal:true});let size=0,text="";
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_CHAT_HISTORY_BYTES+1024)throw Error("Body too large");text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode()) as unknown;}
 finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}
const failed=(e:unknown)=>Response.json({error:e instanceof ChatHistoryConflict?"Uložená historie se změnila. Nejdříve ji načti.":"Historii nelze bezpečně přečíst nebo uložit."},{status:e instanceof ChatHistoryConflict?409:500,headers});
export async function GET(request:Request){
 const blocked=gate(request);if(blocked)return blocked;
 try{return Response.json(store().read(),{headers});}catch(e){return failed(e);}
}
export async function POST(request:Request){
 const blocked=gate(request);if(blocked)return blocked;
 let raw:unknown;try{raw=await body(request);}catch{return Response.json({error:"Neplatný obsah historie."},{status:400,headers});}
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return Response.json({error:"Neplatný obsah historie."},{status:400,headers});
 const r=raw as Record<string,unknown>;
 if(!validHistoryRevision(r.revision)||r.confirmed!==true||!((r.action==="save"&&Object.keys(r).length===4&&parseChatHistory(r.history))||(r.action==="clear"&&Object.keys(r).length===3)))return Response.json({error:"Neplatný obsah historie."},{status:400,headers});
 try{return Response.json(r.action==="save"?store().save(r.revision,r.history):store().clear(r.revision),{headers});}catch(e){return failed(e);}
}
