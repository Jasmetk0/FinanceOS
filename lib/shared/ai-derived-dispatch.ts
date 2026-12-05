import {validLocalQuestion} from "./local-analysis.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";
import {inspectStructuredReadScope} from "./ai-structured-read-scope.ts";
import {parsePositionSymbol} from "./ai-position-evidence.ts";
import {inspectPositionQuestionIdentity} from "./ai-position-question-identity.ts";
import {recognizeBudgetAverageOperation,buildBudgetMonthlyAveragePreview} from "./ai-budget-monthly-average.ts";
import {recognizePositionUnitOperation,buildPositionUnitValuePreview} from "./ai-position-unit-value.ts";
import {recognizeComparisonOperation,recognizeRelativeComparisonOperation,buildFinancialComparisonPreview,buildRelativeFinancialComparisonPreview} from "./ai-financial-comparison.ts";
import {recognizeGoalProgressOperation,buildGoalProgressPreview} from "./ai-goal-progress.ts";

type Scope="budget"|"position"|"portfolio"|"goal";
type Family="monthly-average"|"unit-value"|"absolute-comparison"|"relative-comparison"|"goal-progress";
type Candidate={family:Family;id:string;scopes:Scope[];periodText:string|null;mentionedTicker:string|null};
type Reports=Partial<Record<Scope,unknown>>;
type Confirmations={ticker?:unknown;goalContext?:unknown};

/** Pure plan: no report access, no implicit confirmations, no model calls.
 * Each grammar is owned by its calculator. Never choose by priority if
 * more than one recognizer matches. This is not a general intent parser. */
export function planDerivedOperation(question:unknown,referenceDate:string){
 if(!validLocalQuestion(question))throw Error("Invalid derived question");
 inspectQuestionPeriod(question,referenceDate);
 const base={schema:"financeos-derived-plan-v1" as const,question,referenceDate,
   financialDataRead:false as const,financialDataFetched:false as const,
   executionAuthorized:false as const,semanticVerified:false as const,modelUsed:false as const,
   requiresUserConfirmation:true as const};
 const empty={operation:null,requiredReports:[] as Scope[],period:null,mentionedTicker:null,requiredConfirmations:[] as string[]};
 if(inspectStructuredReadScope(question).status==="unsupported-action")
   return {...base,...empty,status:"unsupported" as const,reason:"explicit-action" as const};
 const matches:Candidate[]=[];
 const average=recognizeBudgetAverageOperation(question);
 if(average)matches.push({family:"monthly-average",id:average.id,scopes:["budget"],periodText:average.periodText,mentionedTicker:null});
 const unit=recognizePositionUnitOperation(question);
 if(unit)matches.push({family:"unit-value",id:unit.id,scopes:["position"],periodText:null,mentionedTicker:unit.mentionedTicker});
 const absolute=recognizeComparisonOperation(question);
 if(absolute)matches.push({family:"absolute-comparison",id:absolute.id,scopes:[absolute.scope],periodText:absolute.periodText,mentionedTicker:null});
 const relative=recognizeRelativeComparisonOperation(question);
 if(relative)matches.push({family:"relative-comparison",id:relative.id,scopes:[relative.scope],periodText:relative.periodText,mentionedTicker:null});
 const goal=recognizeGoalProgressOperation(question);
 if(goal)matches.push({family:"goal-progress",id:goal.id,scopes:["portfolio","goal"],periodText:null,mentionedTicker:null});
 if(matches.length!==1)return {...base,...empty,status:"clarify" as const,reason:matches.length?"ambiguous-operation" as const:"unrecognized-operation" as const};
 const m=matches[0];
 const period=m.periodText?inspectQuestionPeriod(m.periodText,referenceDate):null;
 if(period&&period.status!=="recognized")return {...base,...empty,status:"clarify" as const,reason:"unresolved-period" as const};
 return {...base,status:"review" as const,reason:null,operation:{family:m.family,id:m.id},
   requiredReports:[...m.scopes],period,mentionedTicker:m.mentionedTicker,
   requiredConfirmations:m.family==="unit-value"?["ticker"]:m.family==="goal-progress"?["goalContext"]:[]};
}

/** Rebuild the plan from the question; never trust a supplied plan.
 * Check explicit confirmations before accessing even the selected reports.
 * Read only the required report keys. Preserve the underlying calculator's
 * result contract, including all caveats and its own validation. */
export function buildDerivedOperationPreview(question:unknown,referenceDate:string,reports:Reports={},confirmations:Confirmations={}){
 const plan=planDerivedOperation(question,referenceDate);
 const base={schema:"financeos-derived-dispatch-v1" as const,plan,
   executionAuthorized:false as const,financialDataFetched:false as const,
   sourceAuthenticityVerified:false as const,semanticVerified:false as const,modelUsed:false as const,
   requiresUserConfirmation:true as const};
 if(plan.status!=="review"||!plan.operation)return {...base,status:plan.status,reason:plan.reason,result:null};
 const family=plan.operation.family;
 let ticker:string|null=null;
 if(family==="unit-value"){
   ticker=parsePositionSymbol(confirmations.ticker);
   if(!ticker)return {...base,status:"blocked" as const,reason:"ticker-unconfirmed" as const,result:null};
   if((plan.mentionedTicker!==null&&plan.mentionedTicker!==ticker)||inspectPositionQuestionIdentity(question,ticker).status!=="consistent")
     return {...base,status:"blocked" as const,reason:"ticker-conflict" as const,result:null};
 }
 let goalContext:unknown=null;
 if(family==="goal-progress"){
   goalContext=confirmations.goalContext;
   if(goalContext!=="same-user-current-czk-goal-comparison")
     return {...base,status:"blocked" as const,reason:"comparison-context-unconfirmed" as const,result:null};
 }
 // Capture each required slot once. Do not spread, clone or enumerate
 // the report collection; unused data stays outside the calculation.
 const selected:Reports=Object.create(null);
 for(const scope of plan.requiredReports){
   const report=Object.hasOwn(reports,scope)?reports[scope]:null;
   if(report==null)return {...base,status:"blocked" as const,reason:"missing-report" as const,result:null};
   selected[scope]=report;
 }
 const result=family==="monthly-average"?buildBudgetMonthlyAveragePreview(question,referenceDate,selected.budget):
   family==="unit-value"?buildPositionUnitValuePreview(question,referenceDate,selected.position,ticker):
   family==="absolute-comparison"?buildFinancialComparisonPreview(question,referenceDate,selected[plan.requiredReports[0]]):
   family==="relative-comparison"?buildRelativeFinancialComparisonPreview(question,referenceDate,selected[plan.requiredReports[0]]):
   buildGoalProgressPreview(question,referenceDate,selected.portfolio,selected.goal,goalContext);
 if(result.metric?.id!==plan.operation.id)throw Error("Inconsistent derived operation dispatch");
 return {...base,status:result.status,reason:result.reason,result};
}
