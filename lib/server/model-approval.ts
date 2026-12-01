import {buildLocalQuestionHandoff,type LocalAnalysis} from "../shared/local-analysis.ts";
export function approvedModelHandoff(raw:unknown,model:string,report:LocalAnalysis){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==3||r.model!==model||r.confirmed!==true||typeof r.handoff!=="string"||r.handoff.length>12000)return null;
 try{
   const candidate=JSON.parse(r.handoff);
   if(typeof candidate?.question?.id!=="string"||typeof candidate?.receivedAt!=="string")return null;
   const canonical=buildLocalQuestionHandoff(report,candidate.question.id,candidate.receivedAt);
   if(!canonical||JSON.stringify(canonical,null,2)!==r.handoff)return null;
   return canonical;
 }catch{return null;}
}
export async function readModelApproval(request:Request):Promise<unknown>{
 if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")throw Error("Invalid body type");
 const reader=request.body?.getReader();
 if(!reader)throw Error("Missing body");
 const decoder=new TextDecoder("utf-8",{fatal:true});let bytes=0,text="";
 try{
   for(;;){
     const {done,value}=await reader.read();if(done)break;
     bytes+=value.byteLength;if(bytes>32768)throw Error("Body too large");
     text+=decoder.decode(value,{stream:true});
   }
   return JSON.parse(text+decoder.decode());
 }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}
