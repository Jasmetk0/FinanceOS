// Research-only host. Load a verified package once per host, create
// independent answer sessions per conversation. No fitting or corpus imports.
import {readSemanticRuntimePackage} from "./load-ai-semantic-runtime-package.mjs";
import {createFinancialAnswerSession} from "../lib/shared/ai-financial-conversation-answer.ts";
import {inspectFinancialSemanticAdviceEligibility,buildFinancialSemanticAdvice} from "../lib/shared/ai-financial-semantic-advice.ts";
export function createLocalSemanticRuntimeHost(path){
 const runtime=readSemanticRuntimePackage(path);
 function createSession(){
   const session=createFinancialAnswerSession();
   function suggest(question,referenceDate){
     const {revision,context}=session.plan(question,referenceDate);
     const eligible=inspectFinancialSemanticAdviceEligibility(question,referenceDate,context).eligible;
     let candidate=null,advisoryModelConsulted=false,modelUnavailable=false;
     if(eligible){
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
 return Object.freeze({metadata:runtime.metadata,createSession});
}
