import {validLocalQuestion} from "./local-analysis.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";
import {inspectStructuredReadScope} from "./ai-structured-read-scope.ts";
import {normalizeFinancialLanguage} from "./ai-compositional-budget-language.ts";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "./ai-unified-analysis.ts";
import {hasExplicitBatchBoundary,planFinancialQuestionBatch} from "./ai-financial-question-batch.ts";
import {buildFinancialQuestionBatchPreview} from "./ai-financial-question-batch-preview.ts";
import {planPositionFollowup,buildPositionFollowupPreview} from "./ai-position-followup.ts";
import {planBudgetFollowup,buildBudgetFollowupPreview} from "./ai-budget-followup.ts";
import {planPortfolioFollowup,buildPortfolioFollowupPreview} from "./ai-portfolio-followup.ts";
import {planGoalFollowup,buildGoalFollowupPreview} from "./ai-goal-followup.ts";

type Mode="single"|"batch"|"followup";
type Family="position"|"budget"|"portfolio"|"goal";
const families=[
 {family:"position",plan:planPositionFollowup,preview:buildPositionFollowupPreview},
 {family:"budget",plan:planBudgetFollowup,preview:buildBudgetFollowupPreview},
 {family:"portfolio",plan:planPortfolioFollowup,preview:buildPortfolioFollowupPreview},
 {family:"goal",plan:planGoalFollowup,preview:buildGoalFollowupPreview}
] as const;
type FollowupPlan=ReturnType<(typeof families)[number]["plan"]>;
type SinglePlan=ReturnType<typeof planUnifiedAnalysis>;
type BatchPlan=ReturnType<typeof planFinancialQuestionBatch>;
function ownValue(object:unknown,key:PropertyKey):unknown{
 if(!object||typeof object!=="object")return undefined;
 const d=Object.getOwnPropertyDescriptor(object,key);
 return d&&"value" in d?d.value:undefined;
}
/** Route a single turn without inspecting financial inputs.
 * Explicit batch boundaries and leading followup conjunctions commit
 * to their own interpretation path, including on failure. Never fall
 * back from an unresolved compound or contextual request to a total.
 * Context is caller-supplied, not authenticated history or memory. */
export function planFinancialConversationTurn(question:unknown,referenceDate:string,context:unknown=null){
 if(!validLocalQuestion(question))throw Error("Invalid financial conversation question");
 inspectQuestionPeriod(question,referenceDate);
 const base={schema:"financeos-financial-conversation-plan-v1" as const,question,referenceDate,
   financialDataRead:false as const,financialDataFetched:false as const,executionAuthorized:false as const,
   semanticVerified:false as const,contextAuthenticityVerified:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 const empty={mode:null,followupFamily:null,single:null as SinglePlan|null,batch:null as BatchPlan|null,followup:null as FollowupPlan|null,
   requiredReports:[] as string[],requestCount:0};
 const contextual=/^a +/u.test(normalizeFinancialLanguage(question));
 const compound=hasExplicitBatchBoundary(question);
 const command=question.replace(/^a +/iu,"");
 if(inspectStructuredReadScope(question).status==="unsupported-action"||
    (command!==question&&validLocalQuestion(command)&&inspectStructuredReadScope(command).status==="unsupported-action"))
   return {...base,...empty,status:"unsupported" as const,reason:"explicit-action" as const,attemptedMode:null as Mode|null};
 if(contextual&&compound)return {...base,...empty,status:"clarify" as const,reason:"mixed-context-and-batch" as const,attemptedMode:"followup" as const};
 if(compound){
   const p=planFinancialQuestionBatch(question,referenceDate);
   if(p.status!=="review")return {...base,...empty,status:p.status,reason:p.reason,attemptedMode:"batch" as const};
   return {...base,...empty,status:"review" as const,reason:null,attemptedMode:"batch" as const,mode:"batch" as const,
     batch:p,requiredReports:[...p.requiredReports],requestCount:p.requestCount};
 }
 if(contextual){
   const prior=ownValue(context,"previousQuestion"),priorDate=ownValue(context,"previousReferenceDate");
   if(!validLocalQuestion(prior)||priorDate!==referenceDate)return {...base,...empty,status:"clarify" as const,reason:"missing-or-stale-context" as const,attemptedMode:"followup" as const};
   const proposals=families.map(f=>({family:f.family,plan:f.plan(question,referenceDate,prior,priorDate)}));
   if(proposals.some(p=>p.plan.status==="unsupported"))return {...base,...empty,status:"unsupported" as const,reason:"explicit-action" as const,attemptedMode:"followup" as const};
   const accepted=proposals.filter(p=>p.plan.status==="review"&&p.plan.semantic);
   if(accepted.length!==1)return {...base,...empty,status:"clarify" as const,
     reason:accepted.length?"ambiguous-followup" as const:"unresolved-followup" as const,attemptedMode:"followup" as const};
   const {family,plan}=accepted[0];
   return {...base,...empty,status:"review" as const,reason:null,attemptedMode:"followup" as const,mode:"followup" as const,
     followupFamily:family as Family,followup:plan,requiredReports:[...plan.requiredReports],requestCount:plan.semantic!.requests.length};
 }
 const p=planUnifiedAnalysis(question,referenceDate);
 if(p.status!=="review"||!p.semantic)return {...base,...empty,status:p.status,reason:p.reason,attemptedMode:"single" as const};
 return {...base,...empty,status:"review" as const,reason:null,attemptedMode:"single" as const,mode:"single" as const,
   single:p,requiredReports:[...p.requiredReports],requestCount:p.semantic.requests.length};
}

type SingleInput={mode:"single";reports?:Parameters<typeof buildUnifiedAnalysisPreview>[2];confirmations?:Parameters<typeof buildUnifiedAnalysisPreview>[3]};
type BatchInput={mode:"batch";reportSlots?:Parameters<typeof buildFinancialQuestionBatchPreview>[2];declarations?:Parameters<typeof buildFinancialQuestionBatchPreview>[3]};
type FollowupInput={mode:"followup";reports?:Parameters<typeof buildUnifiedAnalysisPreview>[2];declaration?:unknown};
export type ConversationPreviewInput=SingleInput|BatchInput|FollowupInput;
function objectOrEmpty<T extends object>(raw:unknown):T{
 return (raw&&typeof raw==="object"&&!Array.isArray(raw)?raw:{}) as T;
}
/** Dispatch only a freshly selected plan. Explicit input mode prevents
 * accidental reuse of a confirmation envelope from a different path.
 * Preserve the original preview (including evidence caveats); no result
 * synthesis, model, provider or persistence is involved. */
export function buildFinancialConversationPreview(question:unknown,referenceDate:string,context:unknown=null,input:ConversationPreviewInput|null=null){
 const plan=planFinancialConversationTurn(question,referenceDate,context);
 const base={schema:"financeos-financial-conversation-preview-v1" as const,plan,
   executionAuthorized:false as const,financialDataFetched:false as const,sourceAuthenticityVerified:false as const,
   contextAuthenticityVerified:false as const,semanticVerified:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 if(plan.status!=="review"||!plan.mode)return {...base,status:plan.status,reason:plan.reason,preview:null};
 if(ownValue(input,"mode")!==plan.mode)return {...base,status:"blocked" as const,reason:"preview-mode-unconfirmed",preview:null};
 if(plan.mode==="single"){
   const c=ownValue(input,"confirmations");
   const confirmations={scope:ownValue(c,"scope"),ticker:ownValue(c,"ticker"),goalContext:ownValue(c,"goalContext")};
   const reports=objectOrEmpty<NonNullable<SingleInput["reports"]>>(ownValue(input,"reports"));
   const preview=buildUnifiedAnalysisPreview(question,referenceDate,reports,confirmations);
   return {...base,status:preview.status,reason:preview.reason,preview};
 }
 if(plan.mode==="batch"){
   const reports=objectOrEmpty<NonNullable<BatchInput["reportSlots"]>>(ownValue(input,"reportSlots"));
   const declarations=objectOrEmpty<NonNullable<BatchInput["declarations"]>>(ownValue(input,"declarations"));
   const preview=buildFinancialQuestionBatchPreview(question,referenceDate,reports,declarations);
   return {...base,status:preview.status,reason:preview.reason,preview};
 }
 const selected=families.find(f=>f.family===plan.followupFamily);
 const prior=plan.followup?.previousQuestion;
 if(!selected||!prior)throw Error("Inconsistent conversation followup plan");
 const reports=objectOrEmpty<NonNullable<FollowupInput["reports"]>>(ownValue(input,"reports"));
 const preview=selected.preview(question,referenceDate,prior,referenceDate,reports,ownValue(input,"declaration"));
 return {...base,status:preview.status,reason:preview.reason,preview};
}
