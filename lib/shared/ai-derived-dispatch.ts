import {validLocalQuestion} from "./local-analysis.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";
import {interpretDerivedQuestion,type SemanticScope} from "./ai-derived-semantics.ts";
import {parsePositionSymbol} from "./ai-position-evidence.ts";
import {inspectPositionQuestionIdentity} from "./ai-position-question-identity.ts";
import {buildBudgetMonthlyAveragePreview} from "./ai-budget-monthly-average.ts";
import {buildPositionUnitValuePreview} from "./ai-position-unit-value.ts";
import {buildFinancialComparisonPreview,buildRelativeFinancialComparisonPreview} from "./ai-financial-comparison.ts";
import {buildGoalProgressPreview} from "./ai-goal-progress.ts";

type Scope=SemanticScope;
type Reports=Partial<Record<Scope,unknown>>;
type Confirmations={ticker?:unknown;goalContext?:unknown};

/** Pure plan: no report access, no implicit confirmations, no model calls.
 * The semantic interpreter selects a unique compositional meaning.
 * This is not a general intent parser or executable external plan. */
export function planDerivedOperation(question:unknown,referenceDate:string){
 if(!validLocalQuestion(question))throw Error("Invalid derived question");
 const semantic=interpretDerivedQuestion(question,referenceDate);
 const base={schema:"financeos-derived-plan-v1" as const,question,referenceDate,
   financialDataRead:false as const,financialDataFetched:false as const,
   executionAuthorized:false as const,semanticVerified:false as const,modelUsed:false as const,
   requiresUserConfirmation:true as const};
 const empty={operation:null,requiredReports:[] as Scope[],period:null,mentionedTicker:null,requiredConfirmations:[] as string[],semantic};
 if(semantic.status!=="review"||!semantic.meaning||!semantic.language)
   return {...base,...empty,status:semantic.status,reason:semantic.reason};
 const m=semantic.meaning;
 const period=semantic.language.periodText?inspectQuestionPeriod(semantic.language.periodText,referenceDate):null;
 return {...base,status:"review" as const,reason:null,operation:{family:m.operation.family,id:m.operation.id},
   requiredReports:[...m.requiredReports],period,mentionedTicker:m.identity.mentionedTicker,
   requiredConfirmations:[...m.requiredConfirmations],semantic};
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
 const meaning=plan.semantic.meaning;
 if(!meaning||result.metric?.id!==plan.operation.id||result.metric.unit!==meaning.resultUnit)
   throw Error("Inconsistent derived operation dispatch");
 const sourceIds="sourceMetricIds" in result.metric?result.metric.sourceMetricIds:[result.metric.sourceMetricId];
 if(sourceIds.length!==meaning.operands.length||sourceIds.some((id,i)=>id!==meaning.operands[i].metricId))
   throw Error("Inconsistent derived operand dispatch");
 if(family==="relative-comparison"&&(!("baselineMetricId" in result.metric)||result.metric.baselineMetricId!==meaning.operands[1].metricId))
   throw Error("Inconsistent derived baseline dispatch");
 return {...base,status:result.status,reason:result.reason,result};
}
