import {planFinancialConversationTurn,buildFinancialConversationPreview,type ConversationPreviewInput} from "./ai-financial-conversation.ts";
import {validLocalQuestion} from "./local-analysis.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";

type Anchor={previousQuestion:string;previousReferenceDate:string};
type Preview=ReturnType<typeof buildFinancialConversationPreview>;
type SessionPlan=ReturnType<typeof planFinancialConversationTurn>;
function nextAnchor(plan:SessionPlan,status:string):Anchor|null{
 if(status!=="value-review"&&status!=="values-review")return null;
 const question=plan.mode==="single"?plan.question:plan.mode==="followup"?plan.followup?.resolvedQuestion:null;
 // A batch can have several unrelated contexts. Never silently select
 // the first or last item. A partial/failed response cannot be an anchor.
 if(!validLocalQuestion(question))return null;
 return {previousQuestion:question,previousReferenceDate:plan.referenceDate};
}
/** In-memory, single-owner session helper. The host must create separate
 * instances for separate conversations/users and dispose of them itself.
 * Holds one lexical anchor only: no reports, values, declarations, model
 * output or full transcript. It is not authenticated history.
 *
 * Planning is pure. A matching revision is required for submit, and the
 * engine replans on submit. Every consumed turn invalidates the revision;
 * successful single/followup previews replace the anchor, all other
 * outcomes clear it. A reset also invalidates outstanding revisions.
 */
export function createFinancialConversationSession(){
 let anchor:Anchor|null=null;
 let revision=0;
 let active=false;
 const assertIdle=()=>{if(active)throw Error("Conversation session is processing a turn");};
 const advance=()=>{
   if(revision>=Number.MAX_SAFE_INTEGER)throw Error("Conversation session revision exhausted");
   revision++;
 };
 function snapshot(){
   return {schema:"financeos-conversation-session-state-v1" as const,revision,
     anchor:anchor?{...anchor}:null,contextAuthenticityVerified:false as const,
     financialValuesStored:false as const,confirmationsStored:false as const,persistent:false as const};
 }
 function contextFor(referenceDate:string):Anchor|null{
   return anchor?.previousReferenceDate===referenceDate?{...anchor}:null;
 }
 function plan(question:unknown,referenceDate:string){
   assertIdle();
   const context=contextFor(referenceDate);
   const proposal=planFinancialConversationTurn(question,referenceDate,context);
   return {schema:"financeos-conversation-session-plan-v1" as const,revision,context,proposal};
 }
 function submit(question:unknown,referenceDate:string,expectedRevision:unknown,input:ConversationPreviewInput|null=null){
   assertIdle();
   if(!validLocalQuestion(question))throw Error("Invalid session question");
   inspectQuestionPeriod(question,referenceDate);
   const base={schema:"financeos-conversation-session-turn-v1" as const,executionAuthorized:false as const,
     contextAuthenticityVerified:false as const,modelUsed:false as const,financialDataFetched:false as const};
   if(expectedRevision!==revision)return {...base,status:"blocked" as const,reason:"session-revision-conflict" as const,
     preview:null as Preview|null,state:snapshot()};
   const context=contextFor(referenceDate);
   advance();
   // Clear before inspecting caller-supplied inputs, so exceptions cannot
   // leave a stale anchor. Guard against reentrant report getters.
   anchor=null;
   active=true;
   try{
     const preview=buildFinancialConversationPreview(question,referenceDate,context,input);
     anchor=nextAnchor(preview.plan,preview.status);
     return {...base,status:preview.status,reason:preview.reason,preview,state:snapshot()};
   }finally{active=false;}
 }
 function reset(){
   assertIdle();
   advance();
   anchor=null;
   return snapshot();
 }
 return Object.freeze({snapshot,plan,submit,reset});
}
