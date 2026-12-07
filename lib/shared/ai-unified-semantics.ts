import type {interpretDerivedQuestion,SemanticScope} from "./ai-derived-semantics.ts";
import type {buildStructuredQuery} from "./ai-structured-query.ts";
import {inspectPositionQuestionIdentity} from "./ai-position-question-identity.ts";
import type {MonthRange} from "./ai-question-parameters.ts";

type DerivedMeaning=NonNullable<ReturnType<typeof interpretDerivedQuestion>["meaning"]>;
type CanonicalPlan=ReturnType<typeof buildStructuredQuery>;
type CanonicalMetric=CanonicalPlan["metricCandidates"][number];
type CanonicalRequest={
 operation:{family:"canonical-read";id:string;formula:"project-canonical-metric"};
 operands:{metricId:string;scope:SemanticScope;unit:CanonicalMetric["unit"];role:"recorded-source";findingId:string}[];
 resultUnit:CanonicalMetric["unit"];
};
type DerivedRequest=Pick<DerivedMeaning,"operation"|"operands"|"resultUnit">;
type Period=DerivedMeaning["period"]|{kind:"recorded-budget-summary";range:null};
type Meaning={
 schema:"financeos-unified-semantics-v1";
 requests:(CanonicalRequest|DerivedRequest)[];
 period:Period;
 identity:{mentionedTicker:string|null;mentionedTickers:string[];confirmed:false};
 requiredReports:SemanticScope[];
 requiredConfirmations:("scope"|"ticker"|"goalContext")[];
 financialDataRead:false;financialDataFetched:false;semanticVerified:false;executionAuthorized:false;modelUsed:false;requiresUserConfirmation:true;
};
const flags={schema:"financeos-unified-semantics-v1" as const,financialDataRead:false as const,
 financialDataFetched:false as const,semanticVerified:false as const,executionAuthorized:false as const,
 modelUsed:false as const,requiresUserConfirmation:true as const};
function identity(mentionedTickers:string[]){
 return {mentionedTicker:mentionedTickers.length===1?mentionedTickers[0]:null,mentionedTickers:[...mentionedTickers],confirmed:false as const};
}
/** Internal value-free projection of a freshly built advisory catalog plan.
 * One request per selected metric, in catalog order, not question order.
 * Never infer a historical range from the available report. The source
 * may contain declared or calculated metrics, not just recorded amounts. */
export function projectCanonicalMeaning(scope:SemanticScope,plan:CanonicalPlan):Meaning{
 if(plan.status!=="review"||plan.routing.topic!==scope||!plan.metricCandidates.length||
    plan.blockers.some(b=>b!=="period-unverified"&&b!=="manual-prerequisite")||
    plan.parameters.period.status==="clarify")
   throw Error("Inconsistent canonical semantic projection");
 const requests:CanonicalRequest[]=plan.metricCandidates.map(m=>({
   operation:{family:"canonical-read",id:m.id,formula:"project-canonical-metric"},
   operands:[{metricId:m.id,scope,unit:m.unit,role:"recorded-source",findingId:m.findingId}],
   resultUnit:m.unit
 }));
 const period=plan.parameters.period;
 let temporal:Period;
 if(period.status==="recognized"){
   if(!period.range)throw Error("Missing canonical period range");
   const range:MonthRange={...period.range};
   temporal={kind:"explicit-month-range",range};
 }else temporal=scope==="budget"?{kind:"recorded-budget-summary",range:null}:{kind:"recorded-snapshot",range:null};
 const hints=scope==="position"?inspectPositionQuestionIdentity(plan.question,null).mentioned:[];
 return {...flags,requests,period:temporal,identity:identity(hints),requiredReports:[scope],requiredConfirmations:scope==="position"?["scope","ticker"]:["scope"]};
}
/** Project the existing derived meaning into the same request-list shape.
 * The list currently has exactly one derived operation; it is not a
 * multi-operation executable plan. No external proposal is trusted. */
export function projectDerivedMeaning(meaning:DerivedMeaning):Meaning{
 const {operation,operands,resultUnit,period,requiredReports,requiredConfirmations}=meaning;
 return {...flags,requests:[{operation:{...operation},operands:operands.map(o=>({...o})),resultUnit}],
   period:period.kind==="explicit-month-range"?{kind:period.kind,range:{...period.range}}:{kind:period.kind,range:null},
   identity:identity(meaning.identity.mentionedTicker===null?[]:[meaning.identity.mentionedTicker]),
   requiredReports:[...requiredReports],requiredConfirmations:[...requiredConfirmations]};
}
/** Compare every canonical row, including unavailable and withheld rows.
 * The evidence layer alone decides whether a value may be disclosed. */
export function assertCanonicalMeaningRows(meaning:Meaning,rows:readonly {id:string;findingId:string;unit:string}[]){
 if(rows.length!==meaning.requests.length)throw Error("Inconsistent canonical semantic row count");
 for(let i=0;i<rows.length;i++){
   const request=meaning.requests[i],row=rows[i],operand=request.operands[0];
   if(request.operation.family!=="canonical-read"||request.operands.length!==1||
      row.id!==request.operation.id||row.id!==operand.metricId||row.unit!==request.resultUnit||
      operand.role!=="recorded-source"||!("findingId" in operand)||row.findingId!==operand.findingId)
     throw Error("Inconsistent canonical semantic row");
 }
}
