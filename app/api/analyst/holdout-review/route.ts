import {localOnly} from "@/lib/server/local-only";
import {isPreviewMode} from "@/lib/server/preview-policy";
import {compareHoldout,MAX_HOLDOUT_COMPARISON_BYTES} from "@/lib/server/ai-holdout-comparison";
import {holdoutReviewMaterial} from "@/lib/server/ai-holdout";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
async function read(request:Request){
 if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")throw Error("Invalid type");
 const reader=request.body?.getReader();if(!reader)throw Error("Missing body");
 let size=0,text="";const decoder=new TextDecoder("utf-8",{fatal:true});
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_HOLDOUT_COMPARISON_BYTES)throw Error("Too large");text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode()) as unknown;}
 finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}
export async function POST(request:Request){
 const blocked=localOnly(request);if(blocked)return blocked;
 if(isPreviewMode())return Response.json({error:"Holdout Review není v Preview povolen."},{status:403,headers});
 if(new URL(request.url).search)return Response.json({error:"Neplatný požadavek."},{status:400,headers});
 try{return Response.json({comparison:compareHoldout(await read(request)),material:holdoutReviewMaterial()},{headers});}
 catch{return Response.json({error:"Podklady holdoutu neodpovídají aktuální sadě nebo generaci."},{status:400,headers});}
}
