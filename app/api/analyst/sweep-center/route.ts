import {localOnly} from "@/lib/server/local-only";
import {isPreviewMode} from "@/lib/server/preview-policy";
import {compareSweepCenter,MAX_SWEEP_CENTER_BYTES} from "@/lib/server/ai-sweep-center";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
async function read(request:Request){
 if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")throw Error("Invalid type");
 const reader=request.body?.getReader();if(!reader)throw Error("Missing body");
 let size=0,text="";const decoder=new TextDecoder("utf-8",{fatal:true});
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_SWEEP_CENTER_BYTES)throw Error("Too large");text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode()) as unknown;}
 finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}
export async function POST(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 if(isPreviewMode())return Response.json({error:"Centrum experimentů není v Preview povoleno."},{status:403,headers});
 if(new URL(request.url).search)return Response.json({error:"Neplatný požadavek."},{status:400,headers});
 try{return Response.json(compareSweepCenter(await read(request)),{headers});}
 catch{return Response.json({error:"Podklady neodpovídají aktuálnímu datasetu a čtyřem srovnatelným konfiguracím."},{status:400,headers});}
}
