import {planFinancialQuestionBatch} from "./ai-financial-question-batch.ts";
import {buildUnifiedAnalysisPreview} from "./ai-unified-analysis.ts";
import {parsePositionSymbol} from "./ai-position-evidence.ts";
import {inspectPositionQuestionIdentity} from "./ai-position-question-identity.ts";
import type {SemanticScope} from "./ai-derived-semantics.ts";

type Item=ReturnType<typeof planFinancialQuestionBatch>["items"][number];
type Reports=Partial<Record<SemanticScope,unknown>>;
type Declaration={question:string;scope?:unknown;ticker?:unknown;goalContext?:unknown};
type Declarations=Partial<Record<number,Declaration>>;
type ReportSlots=Partial<Record<number,Reports>>;
type Preview=ReturnType<typeof buildUnifiedAnalysisPreview>;
type Failure={index:number;reason:string};
type Result={index:number;question:string;status:"values-review"|"value-review";result:NonNullable<Preview["result"]>};
const contextToken="same-user-current-czk-goal-comparison";
function ownValue(object:unknown,key:PropertyKey):unknown{
 if(!object||typeof object!=="object")return undefined;
 const descriptor=Object.getOwnPropertyDescriptor(object,key);
 return descriptor&&"value" in descriptor?descriptor.value:undefined;
}
/** Capture a declaration bound to this exact clause. The declaration is
 * not authentication, authorization or evidence of user ownership. */
function preflight(item:Item,raw:unknown){
 const required=item.semantic.requiredConfirmations;
 if(ownValue(raw,"question")!==item.question)return {ok:false as const,reason:"clause-declaration-missing-or-mismatched"};
 const c:{scope?:unknown;ticker?:unknown;goalContext?:unknown}={};
 if(required.includes("scope")){
   c.scope=ownValue(raw,"scope");
   if(c.scope!==item.semantic.requiredReports[0])return {ok:false as const,reason:"canonical-scope-unconfirmed"};
 }
 if(required.includes("ticker")){
   const ticker=parsePositionSymbol(ownValue(raw,"ticker"));
   if(!ticker)return {ok:false as const,reason:"ticker-unconfirmed"};
   if((item.semantic.identity.mentionedTicker!==null&&item.semantic.identity.mentionedTicker!==ticker)||
      inspectPositionQuestionIdentity(item.question,ticker).status!=="consistent")
     return {ok:false as const,reason:"ticker-conflict"};
   c.ticker=ticker;
 }
 if(required.includes("goalContext")){
   if(ownValue(raw,"goalContext")!==contextToken)return {ok:false as const,reason:"comparison-context-unconfirmed"};
   c.goalContext=contextToken;
 }
 return {ok:true as const,confirmations:c};
}
/** Read-only, all-or-nothing response preview over caller-supplied reports.
 * Rebuild the batch; preflight ALL clause-specific declarations before
 * touching ANY report slot. No implicit reuse across clauses, tickers or
 * periods. Evidence validation stays in the existing unified preview.
 * A failed or partial clause suppresses all numerical output. */
export function buildFinancialQuestionBatchPreview(question:unknown,referenceDate:string,reportSlots:ReportSlots={},declarations:Declarations={}){
 const plan=planFinancialQuestionBatch(question,referenceDate);
 const base={schema:"financeos-financial-question-batch-preview-v1" as const,plan,
   executionAuthorized:false as const,financialDataFetched:false as const,semanticVerified:false as const,
   sourceAuthenticityVerified:false as const,completeCoverageVerified:false as const,
   modelUsed:false as const,requiresUserConfirmation:true as const};
 const empty={results:[] as Result[],returnedRequestCount:0};
 if(plan.status!=="review")return {...base,...empty,status:plan.status,reason:plan.reason,failures:[] as Failure[]};
 const confirmations=new Map<number,{scope?:unknown;ticker?:unknown;goalContext?:unknown}>();
 const failures:Failure[]=[];
 for(const item of plan.items){
   const c=preflight(item,ownValue(declarations,item.index));
   if(!c.ok)failures.push({index:item.index,reason:c.reason});
   else confirmations.set(item.index,c.confirmations);
 }
 if(failures.length)return {...base,...empty,status:"blocked" as const,reason:"batch-confirmations-unresolved" as const,failures};
 const selected=new Map<number,Reports>();
 // Only selected own report slots are read, at most once per clause.
 // Capture detached snapshots before calculation; never enumerate an
 // input report collection or reuse a report from another clause.
 for(const item of plan.items){
   try{
     const slot=Object.hasOwn(reportSlots,item.index)?reportSlots[item.index]:null;
     const snapshot:Reports=Object.create(null);
     if(!slot||typeof slot!=="object"){
       failures.push({index:item.index,reason:"missing-clause-reports"});continue;
     }
     let missing=false;
     for(const scope of item.semantic.requiredReports){
       const raw=Object.hasOwn(slot,scope)?slot[scope]:null;
       if(raw==null){missing=true;break;}
       snapshot[scope]=structuredClone(raw);
     }
     if(missing)failures.push({index:item.index,reason:"missing-report"});
     else selected.set(item.index,snapshot);
   }catch{
     failures.push({index:item.index,reason:"invalid-report-snapshot"});
   }
 }
 if(failures.length)return {...base,...empty,status:"blocked" as const,reason:"batch-reports-unresolved" as const,failures};
 const results:Result[]=[];
 for(const item of plan.items){
   try{
     const preview=buildUnifiedAnalysisPreview(item.question,referenceDate,selected.get(item.index)!,confirmations.get(item.index)!);
     if((preview.status!=="values-review"&&preview.status!=="value-review")||!preview.result){
       failures.push({index:item.index,reason:preview.reason??preview.status});
       continue;
     }
     results.push({index:item.index,question:item.question,status:preview.status,result:preview.result});
   }catch{
     failures.push({index:item.index,reason:"invalid-evidence-or-calculation"});
   }
 }
 if(failures.length)return {...base,...empty,status:"blocked" as const,reason:"batch-evidence-unresolved" as const,failures};
 return {...base,status:"values-review" as const,reason:null,failures:[] as Failure[],results,returnedRequestCount:plan.requestCount};
}
