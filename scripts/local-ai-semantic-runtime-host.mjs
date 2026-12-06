// Research-only host. Load a verified package once per host, create
// independent answer sessions per conversation. No fitting or corpus imports.
import {readSemanticRuntimePackage,readSemanticRuntimeBytes} from "./load-ai-semantic-runtime-package.mjs";
import {loadBinarySemanticRuntimePackage} from "../training/semantic-runtime-binary.mjs";
import {createFinancialAnswerSession} from "../lib/shared/ai-financial-conversation-answer.ts";
import {inspectFinancialSemanticAdviceEligibility,buildFinancialSemanticAdvice} from "../lib/shared/ai-financial-semantic-advice.ts";
function validateTransport(transport){
 if(transport!=="json"&&transport!=="binary")throw Error("Invalid semantic runtime transport");
}
function loadRuntime(path,transport){
 validateTransport(transport);
 return transport==="binary"?loadBinarySemanticRuntimePackage(readSemanticRuntimeBytes(path)):readSemanticRuntimePackage(path);
}
function createSessionForRuntime(runtime,unavailable=false){
 const session=createFinancialAnswerSession();
 function suggest(question,referenceDate){
   const {revision,context}=session.plan(question,referenceDate);
   const eligible=inspectFinancialSemanticAdviceEligibility(question,referenceDate,context).eligible;
   let candidate=null,advisoryModelConsulted=false,modelUnavailable=eligible&&unavailable;
   if(eligible&&runtime){
     advisoryModelConsulted=true;
     try{candidate=runtime.conservative(question).candidate;}
     catch{modelUnavailable=true;candidate=null;}
   }
   return {schema:"financeos-research-semantic-advisory-session-v1",revision,
     advice:buildFinancialSemanticAdvice(question,referenceDate,context,candidate),
     advisoryModelConsulted,modelUnavailable,financialDataFetched:false,executionAuthorized:false,
     modelControlsSession:false,deployable:false};
 }
 return Object.freeze({...session,suggest});
}
// Existing API remains JSON-compatible. Explicit transport never falls
// back to another parser if integrity or format checks fail.
export function createLocalSemanticRuntimeHost(path,transport="json"){
 const runtime=loadRuntime(path,transport);
 return Object.freeze({metadata:runtime.metadata,createSession:()=>createSessionForRuntime(runtime)});
}
// Application-facing research startup contract, NOT wired into app routes.
// Trusted host configuration only, not request-body / chat input.
// Disabled is the default; enabled prefers the measured binary format.
export function createLocalFinancialAssistantHost(config={enabled:false}){
 if(!config||typeof config!=="object"||Array.isArray(config)||typeof config.enabled!=="boolean")
   throw Error("Invalid local assistant configuration");
 let runtime=null,status="disabled",transport=null;
 if(config.enabled){
   transport=config.transport===undefined?"binary":config.transport;
   validateTransport(transport);
   const path=config.packagePath;
   if(typeof path!=="string"||!path.trim()||path.length>4096||path.includes("\0"))
     throw Error("Invalid local assistant package path");
   try{runtime=loadRuntime(path,transport);status="ready";}
   catch{status="unavailable";}
 }
 // Never expose filesystem path or raw exception; failure leaves the
 // original deterministic financial engine usable. No automatic retry,
 // training, alternate parser or network fallback.
 const metadata=Object.freeze({schema:"financeos-local-financial-assistant-host-v1",status,transport,
   runtime:runtime?.metadata??null,researchOnly:true,retrainingPerformed:false,productionIntegrated:false,
   executionAuthorized:false,deployable:false});
 return Object.freeze({metadata,createSession:()=>createSessionForRuntime(runtime,status==="unavailable")});
}
