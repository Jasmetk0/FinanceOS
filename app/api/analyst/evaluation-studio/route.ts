import {localOnly} from "@/lib/server/local-only";
import {isPreviewMode} from "@/lib/server/preview-policy";
import {prepareStudioBundle,MAX_STUDIO_BYTES} from "@/lib/server/ai-evaluation-studio";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
async function read(request:Request){
 if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")throw Error("Invalid type");
 const reader=request.body?.getReader();if(!reader)throw Error("Missing body");
 let size=0,text="";const decoder=new TextDecoder("utf-8",{fatal:true});
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_STUDIO_BYTES)throw Error("Too large");text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode()) as unknown;}
 finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}
export async function POST(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 if(isPreviewMode())return Response.json({error:"Evaluation Studio není v Preview povoleno."},{status:403,headers});
 if(new URL(request.url).search)return Response.json({error:"Neplatný požadavek."},{status:400,headers});
 try{return Response.json(prepareStudioBundle(await read(request)),{headers});}
 catch{return Response.json({error:"Report nebo hodnocení není kompatibilní s aktuálním benchmarkem."},{status:400,headers});}
}
