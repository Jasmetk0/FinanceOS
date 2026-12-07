// Offline research session adapter, NOT imported by the production chat.
// The learned predictor sees only the eligible question string. Existing
// plan, submit and reset are unchanged; advice never becomes a confirmation.
import {createFinancialAnswerSession} from "../lib/shared/ai-financial-conversation-answer.ts";
import {inspectFinancialSemanticAdviceEligibility,buildFinancialSemanticAdvice} from "../lib/shared/ai-financial-semantic-advice.ts";
import {createLockedSemanticCandidates} from "./verify-ai-semantic-evaluation-lock.mjs";
export function createResearchSemanticAdvisorySession(){
 const session=createFinancialAnswerSession();
 let predictor=null;
 function suggest(question,referenceDate){
   const {revision,context}=session.plan(question,referenceDate);
   const eligible=inspectFinancialSemanticAdviceEligibility(question,referenceDate,context).eligible;
   let candidate=null,advisoryModelConsulted=false,modelUnavailable=false;
   if(eligible){
     try{
       predictor??=createLockedSemanticCandidates().conservative;
       advisoryModelConsulted=true;
       candidate=predictor(question).candidate;
     }catch{
       // Do not surface arbitrary exception messages or fall back to the
       // weaker reference model on runtime/weight verification failure.
       modelUnavailable=true;candidate=null;
     }
   }
   const advice=buildFinancialSemanticAdvice(question,referenceDate,context,candidate);
   return {schema:"financeos-research-semantic-advisory-session-v1",revision,advice,
     advisoryModelConsulted,modelUnavailable,financialDataFetched:false,executionAuthorized:false,
     modelControlsSession:false,deployable:false};
 }
 return Object.freeze({...session,suggest});
}
