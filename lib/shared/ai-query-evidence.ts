import {inspectPositionQuestionIdentity} from "./ai-position-question-identity.ts";
import {buildStructuredQuery} from "./ai-structured-query.ts";
import {buildFinancialKnowledge} from "./ai-metric-grounding.ts";
import {compareRequestedPeriod,type MonthRange} from "./ai-question-parameters.ts";
import {parsePositionSymbol,POSITION_ANALYSIS_SCHEMA} from "./ai-position-evidence.ts";
import {GOAL_ANALYSIS_SCHEMA} from "./ai-goal-evidence.ts";
import {parseLocalAnalysis,BUDGET_ANALYSIS_SCHEMA,PORTFOLIO_ANALYSIS_SCHEMA,type LocalAnalysis} from "./local-analysis.ts";

const schemas={budget:BUDGET_ANALYSIS_SCHEMA,portfolio:PORTFOLIO_ANALYSIS_SCHEMA,position:POSITION_ANALYSIS_SCHEMA,goal:GOAL_ANALYSIS_SCHEMA} as const;
type Scope=keyof typeof schemas;
type PeriodState="unspecified"|"clarify"|"unknown-coverage"|"different-range"|"gapped-months"|"current-or-future-month"|"exact-recorded-months";
type EvidenceBlocker="question-ticker-conflict"|"report-missing"|"catalog-unsupported"|"ticker-unconfirmed"|"ticker-mismatch"|"period-not-verified"|"metric-unavailable"|"metric-unknown";
function monthIndex(month:string){
 const m=/^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
 if(!m||Number(m[1])<1900||Number(m[1])>2200)return null;
 return Number(m[1])*12+Number(m[2])-1;
}
function monthString(i:number){return String(Math.floor(i/12)).padStart(4,"0")+"-"+String(i%12+1).padStart(2,"0");}

/** Extract only the explicit month inventory from the canonical budget
 * projector. The number of recorded months is not proof of completeness. */
export function inspectRecordedBudgetMonths(report:LocalAnalysis){
 const validated=parseLocalAnalysis(report,BUDGET_ANALYSIS_SCHEMA);
 const finding=validated.findings[0];
 const empty={months:[] as string[],range:null as MonthRange|null,contiguous:false};
 if(finding.status==="unavailable")return empty;
 const m=/^Poslední ([1-3]) dostupné měsíční souhrny \(maximálně 3\): (\d{4}-\d{2}(?:, \d{4}-\d{2}){0,2})\. /u.exec(finding.detail);
 if(!m)return empty;
 const months=m[2].split(", "),indexes=months.map(monthIndex);
 if(months.length!==Number(m[1])||indexes.some(i=>i===null)||indexes.some((i,n)=>n>0&&i!<=indexes[n-1]!))return empty;
 const start=indexes[0]!,last=indexes[indexes.length-1]!;
 const until=monthString(last+1);
 if(monthIndex(until)===null)return empty;
 return {months,range:{from:monthString(start),until},contiguous:indexes.every((i,n)=>i===start+n)};
}

function assessPeriod(plan:ReturnType<typeof buildStructuredQuery>,report:LocalAnalysis|null,referenceDate:string){
 const period=plan.parameters.period;
 const inventory=report?.schema===BUDGET_ANALYSIS_SCHEMA?inspectRecordedBudgetMonths(report):{months:[],range:null,contiguous:false};
 let state:PeriodState;
 if(period.status==="unspecified")state="unspecified";
 else if(period.status==="clarify")state="clarify";
 else if(!inventory.range)state="unknown-coverage";
 else if(!inventory.contiguous)state="gapped-months";
 else if(compareRequestedPeriod(period,inventory.range)!=="exact-range")state="different-range";
 else if(inventory.months.some(m=>m>=referenceDate.slice(0,7)))state="current-or-future-month";
 else state="exact-recorded-months";
 return {state,recordedMonths:inventory.months,recordedRange:inventory.range,
   contiguous:inventory.contiguous,completeCoverageVerified:false as const};
}

/** Inspect an already supplied report. Rebuild the question draft rather
 * than accepting caller-provided plans, selected IDs or coverage claims.
 * Schema checks are structural, not authentication. No numerical values
 * leave this function, and nothing reads or fetches a financial report. */
export function assessStructuredQueryEvidence(question:unknown,referenceDate:string,route:unknown,rawReport:unknown,confirmedTicker:unknown=null){
 const plan=buildStructuredQuery(question,referenceDate,route);
 const topic=plan.routing.topic;
 const vetoed=plan.readScope.status==="unsupported-action";
 const identity=!vetoed&&topic==="position"?inspectPositionQuestionIdentity(question,confirmedTicker):null;
 const conflict=identity?.status==="mismatch"||identity?.status==="multiple";
 const supported=!vetoed&&topic!==null&&Object.hasOwn(schemas,topic);
 const blockers:EvidenceBlocker[]=[];
 let report:LocalAnalysis|null=null;
 if(conflict)blockers.push("question-ticker-conflict");
 else if(supported){
   if(rawReport===null||rawReport===undefined)blockers.push("report-missing");
   else report=parseLocalAnalysis(rawReport,schemas[topic as Scope]);
 }else if(!vetoed&&topic!==null)blockers.push("catalog-unsupported");
 // A route abstention or unsupported catalog never inspects supplied data.
 let tickerState:"not-required"|"unconfirmed"|"mismatch"|"matched"="not-required";
 if(conflict)tickerState="mismatch";
 else if(!vetoed&&topic==="position"){
   const ticker=parsePositionSymbol(confirmedTicker);
   if(!ticker){tickerState="unconfirmed";blockers.push("ticker-unconfirmed");}
   else if(report&&!report.findings.every(f=>f.detail.startsWith("Ticker "+ticker+". "))){
     tickerState="mismatch";blockers.push("ticker-mismatch");
   }else if(report)tickerState="matched";
   else{tickerState="unconfirmed";blockers.push("ticker-unconfirmed");}
 }
 const period=assessPeriod(plan,report,referenceDate);
 if(plan.parameters.period.status==="recognized"&&period.state!=="exact-recorded-months")blockers.push("period-not-verified");
 // Never project a mismatched/unconfirmed position report. Only already
 // selected metric IDs are assessed; no expansion from evidence content.
 const mayInspect=report!==null&&(topic!=="position"||tickerState==="matched");
 const facts=mayInspect&&report?buildFinancialKnowledge(report.findings).facts:[];
 const metrics=plan.metricCandidates.map(candidate=>{
   const fact=facts.find(f=>f.id===candidate.id&&f.findingId===candidate.findingId&&f.unit===candidate.unit);
   const availability=fact?.availability??"unknown";
   if(availability==="unavailable"&&!blockers.includes("metric-unavailable"))blockers.push("metric-unavailable");
   if(availability==="unknown"&&!blockers.includes("metric-unknown"))blockers.push("metric-unknown");
   return {...candidate,availability,findingStatus:fact?.findingStatus??null,origin:fact?.origin??null};
 });
 // A verified inventory only resolves the lexical range blocker, not
 // evidence completeness. A manually supplied matching ticker resolves
 // only that prerequisite, not authorization or identity verification.
 const planBlockers=plan.blockers.filter(b=>!(b==="period-unverified"&&period.state==="exact-recorded-months")&&
   !(b==="manual-prerequisite"&&topic==="position"&&tickerState==="matched"));
 const status=plan.status==="unsupported"?"unsupported" as const:
   blockers.includes("catalog-unsupported")?"blocked" as const:
   plan.status==="clarify"?"clarify" as const:
   planBlockers.length||blockers.length?"blocked" as const:"evidence-review" as const;
 return {schema:"financeos-query-evidence-assessment-v1" as const,plan,status,planBlockers,blockers,period,tickerState,questionIdentity:identity,metrics,
   reportInspected:mayInspect,sourceSchema:report?.schema??null,
   sourceAuthenticityVerified:false as const,completeCoverageVerified:false as const,
   requiresUserConfirmation:true as const,executionAuthorized:false as const,semanticVerified:false as const,
   valuesReturned:false as const};
}
