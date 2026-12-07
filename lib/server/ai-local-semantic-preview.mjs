// Framework-independent Node request boundary for a future local-only
// preview endpoint. No database, profile/history store or model provider.
// This module is NOT mounted as a Next.js route yet.
import {isAbsolute} from "node:path";
import {localRequestRejection} from "../shared/local-request-policy.ts";
import {validLocalQuestion} from "../shared/local-analysis.ts";
import {inspectFinancialSemanticAdviceEligibility,buildFinancialSemanticAdvice} from "../shared/ai-financial-semantic-advice.ts";
import {isPreviewMode} from "./preview-policy.ts";
import {createLocalFinancialAssistantHost} from "../../scripts/local-ai-semantic-runtime-host.mjs";

export const MAX_SEMANTIC_PREVIEW_BYTES=4096;
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const error=(status,code)=>Response.json({error:code},{status,headers});
async function readQuestion(request){
 if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")throw Error("Invalid content type");
 const reader=request.body?.getReader();
 if(!reader)throw Error("Missing body");
 const decoder=new TextDecoder("utf-8",{fatal:true});
 let length=0,text="";
 try{
   for(;;){
     const {done,value}=await reader.read();
     if(done)break;
     length+=value.byteLength;
     if(length>MAX_SEMANTIC_PREVIEW_BYTES)throw Error("Body limit");
     text+=decoder.decode(value,{stream:true});
   }
   const raw=JSON.parse(text+decoder.decode());
   if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length!==2||
      !Object.hasOwn(raw,"question")||!Object.hasOwn(raw,"confirmed")||raw.confirmed!==true||
      !validLocalQuestion(raw.question))throw Error("Invalid question");
   return raw.question;
 }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}
function packageConfig(env){
 const packagePath=env.FINANCEOS_SEMANTIC_ADVICE_PACKAGE;
 const transport=env.FINANCEOS_SEMANTIC_ADVICE_TRANSPORT??"binary";
 // Host-operator configuration, not a request argument. Require an absolute
 // path and reject obvious UNC/device paths. This cannot prove a mount is local.
 if(typeof packagePath!=="string"||packagePath.length>4096||!isAbsolute(packagePath)||
    /^[\\/]{2}/u.test(packagePath)||packagePath.includes("\0")||
    !["json","binary"].includes(transport))throw Error("Invalid operator configuration");
 return {enabled:true,packagePath,transport};
}
function response(status,advice,consulted=false){
 return Response.json({schema:"financeos-local-semantic-preview-v1",status,advice,
   advisoryModelConsulted:consulted,financialDataFetched:false,executionAuthorized:false,
   contextStored:false,researchOnly:true,deployable:false},{headers});
}
/** One stateless question per request. A successful host is reused for this
 * service instance, but there are no persistent conversation/session IDs.
 * Configuration changes require a fresh service instance/process. */
export function createLocalSemanticPreviewService({env=process.env,clock=()=>new Date(),createHost=createLocalFinancialAssistantHost}={}){
 let host=null,attempted=false;
 return async function handle(request){
   const rejection=localRequestRejection(request);
   if(rejection)return error(rejection.status,"LOCAL_REQUEST_REJECTED");
   if(request.method!=="POST")return error(405,"METHOD_NOT_ALLOWED");
   // Stricter than general local routes: explicit same-origin browser origin.
   // The existing guard validates its equality to the loopback host.
   if(!request.headers.has("origin"))return error(403,"ORIGIN_REQUIRED");
   if(new URL(request.url).search)return error(400,"INVALID_QUERY");
   if(isPreviewMode(env)||env.FINANCEOS_SEMANTIC_ADVICE_ENABLED!=="1")return error(403,"SEMANTIC_PREVIEW_DISABLED");
   let question;
   try{question=await readQuestion(request);}catch{return error(400,"INVALID_QUESTION");}
   if(request.signal.aborted)return error(400,"REQUEST_ABORTED");
   // Recheck the gate after awaiting a streamed body.
   if(isPreviewMode(env)||env.FINANCEOS_SEMANTIC_ADVICE_ENABLED!=="1")return error(403,"SEMANTIC_PREVIEW_DISABLED");
   try{
     const date=clock().toISOString().slice(0,10);
     const eligibility=inspectFinancialSemanticAdviceEligibility(question,date,null);
     if(!eligibility.eligible)return response("suppressed",buildFinancialSemanticAdvice(question,date,null,null));
     if(!attempted){
       attempted=true;
       try{host=createHost(packageConfig(env));}catch{host=null;}
     }
     if(!host||host.metadata.status!=="ready")return response("unavailable",buildFinancialSemanticAdvice(question,date,null,null));
     // Fresh empty context, no submit/evidence call. Never accept caller
     // context, reports, model choice, date, routes or output strings.
     const result=host.createSession().suggest(question,date);
     // Reproject using the fixed allowlist instead of trusting arbitrary
     // model text or exposing host metadata / paths.
     const advice=buildFinancialSemanticAdvice(question,date,null,result.modelUnavailable?null:result.advice.candidate);
     return response(result.modelUnavailable?"unavailable":"ready",advice,result.advisoryModelConsulted===true);
   }catch{return error(500,"SEMANTIC_PREVIEW_FAILED");}
 };
}
