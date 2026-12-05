import {CHAT_ANALYSIS_QUESTIONS,validLocalQuestion} from "./local-analysis.ts";
import {planIntentDecision,INTENT_MARKER,baselineIntent} from "./ai-intent-plan.ts";
import {suggestAiTopics} from "./ai-topic-routing.ts";
import {financialMetricCatalog} from "./ai-metric-grounding.ts";
import {matchLocalMetricHints} from "./ai-local-answer.ts";
import {matchComposedMetricHints,matchStructuredMetricHints} from "./ai-structured-metric-hints.ts";
import {inspectMetricConstraint,applyMetricConstraint} from "./ai-metric-constraint.ts";
import {inspectStructuredQualifiers} from "./ai-structured-qualifiers.ts";
import {inspectStructuredReadScope} from "./ai-structured-read-scope.ts";
import {inspectQuestionParameters,inspectQuestionPeriod,inspectQuestionUnits} from "./ai-question-parameters.ts";

type Blocker="ambiguous-alternative"|"cross-scope-metrics"|"unsupported-action"|"route-clarify"|"route-unsupported"|"unresolved-constraint"|"unresolved-period"|"period-unverified"|"unresolved-unit"|"unit-mismatch"|"missing-metric"|"manual-prerequisite";
type Note="other-topic-hints"|"metric-catalog-unavailable";
type Metric=ReturnType<typeof financialMetricCatalog>[number];

/** An advisory draft from question text and a validated routing proposal.
 * It cannot read financial data, supply a ticker, change a date range,
 * perform conversion, or authorize any downstream action. */
export function buildStructuredQuery(question:unknown,referenceDate:unknown,route:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid structured question");
 const routing=planIntentDecision(route);
 const parameters=inspectQuestionParameters(question,referenceDate);
 let metricHintSource:"explicit"|"paraphrase"|"composed"|"none"="none";
 const readScope=inspectStructuredReadScope(question);
 const qualifiers=inspectStructuredQualifiers(question);
 const scope=CHAT_ANALYSIS_QUESTIONS.find(q=>q.id===routing.topic);
 const catalog=scope?financialMetricCatalog(scope.findings):[];
 const allowed=catalog.map(m=>m.id);
 const hints=suggestAiTopics(question);
 const blockers:Blocker[]=[],notes:Note[]=[];
 let constraint:ReturnType<typeof inspectMetricConstraint>|null=null;
 let selected:Metric[]=[];
 if(readScope.status==="unsupported-action"){
   blockers.push("unsupported-action");
 }else if(!scope){
   blockers.push(routing.decision==="unsupported"?"route-unsupported":"route-clarify");
 }else{
   if(hints.some(h=>h.topic!==scope.id))notes.push("other-topic-hints");
   if(routing.prerequisite)blockers.push("manual-prerequisite");
   if(allowed.length){
     constraint=inspectMetricConstraint(question,allowed);
     const hints=constraint.kind==="ordinary"?matchComposedMetricHints(question,allowed):{ids:[],source:"none" as const};
     metricHintSource=hints.source;
     const ids=applyMetricConstraint(constraint,hints.ids,allowed);
     if(constraint.kind==="clarify")blockers.push("unresolved-constraint");
     selected=catalog.filter(m=>ids.includes(m.id));
     if(!selected.length&&constraint.kind!=="clarify")blockers.push("missing-metric");
   }else{
     // Other analysis topics have a report but no canonical metric selector.
     notes.push("metric-catalog-unavailable");
   }
 }
 // A recurring amount in a declared goal is not itself a requested
 // historical aggregate. Only remove the exact cadence phrase for the
 // sole indirect goal-income candidate; every other period cue remains.
 if(scope?.id==="goal"&&metricHintSource==="paraphrase"&&selected.length===1&&selected[0].id==="goal-income"&&parameters.period.reason==="unresolved-period"){
   const cadence=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/\bkazdy mesic\b/u,"mesicne");
   parameters.period=inspectQuestionPeriod(cadence,referenceDate);
 }
 if(parameters.period.status==="clarify")blockers.push("unresolved-period");
 if(parameters.period.status==="recognized")blockers.push("period-unverified");
 // A resolved contrast ending in the exact named quantity metric is
 // not a negated unit conversion. Remove only that affirmative phrase
 // and confirm that no other unit expression remains anywhere.
 if(scope?.id==="position"&&constraint?.kind==="contrast"&&selected.length===1&&selected[0].id==="position-quantity"&&
    parameters.units.status==="clarify"&&parameters.units.requested.length===1&&parameters.units.requested[0]==="quantity"&&
    /^pocet kusu[.!?]?$/u.test(constraint.positive??"")){
   const rest=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/\bpocet kusu[.!?]?\s*$/u,"").trim();
   if(validLocalQuestion(rest)&&inspectQuestionUnits(rest).status==="unspecified")parameters.units={status:"recognized",requested:["quantity"]};
 }
 if(parameters.units.status==="clarify")blockers.push("unresolved-unit");
 else if(parameters.units.status==="recognized"&&scope){
   // No silent pruning or FX/percentage-point conversion. Multiple explicit
   // units are an unordered set, not a binding of individual quantities.
   const wanted=new Set<string>(parameters.units.requested);
   const actual=new Set<string>(selected.map(m=>m.unit));
   // "Počet kusů" names the quantity metric itself; its unit does not
   // constrain other metrics in the same question. Other explicit units
   // keep the conservative whole-set check.
   const namedQuantity=selected.some(m=>m.id==="position-quantity")&&
     /\bpocet kusu\b/u.test(question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase());
   if(namedQuantity){wanted.delete("quantity");actual.delete("quantity");}
   if((!namedQuantity||wanted.size>0)&&(wanted.size!==actual.size||[...wanted].some(unit=>!actual.has(unit))))blockers.push("unit-mismatch");
 }
 // Explicitly named metrics in another supported catalog are not merely
 // generic topic hints. Preserve the selected local candidates for review,
 // but do not return a partial answer for an unresolved multi-scope request.
 if(scope&&allowed.length&&readScope.status!=="unsupported-action"){
   const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
   if(/\b(?:nebo|anebo|ci)\b/u.test(q)&&constraint?.kind!=="contrast")blockers.push("ambiguous-alternative");
   const otherCatalog=CHAT_ANALYSIS_QUESTIONS.filter(t=>t.id!==scope.id).flatMap(t=>financialMetricCatalog(t.findings)).filter(m=>!allowed.includes(m.id));
   const explicitOther=matchLocalMetricHints(question,[...new Set(otherCatalog.map(m=>m.id))]).length>0;
   // Detect a separate, independently recognizable foreign paraphrase as
   // well as a local clause. Do not match fragments of a single dependent
   // phrase, infer a route, or merge reports from different scopes.
   let indirectOther=false;
   if(!explicitOther&&constraint?.kind==="ordinary"&&selected.length){
     const parts=q.split(/\s*,(?!\s*(?:kter\w*\b|co\b|ze\b|aby\b|pokud\b))\s*|\s*;\s*|\s+a\s+/u).map(p=>p.trim()).filter(Boolean);
     if(parts.length>=2&&parts.length<=8&&parts.every(validLocalQuestion)){
       const local=parts.map(p=>matchStructuredMetricHints(p,allowed).ids.length>0);
       const foreignCatalogs=CHAT_ANALYSIS_QUESTIONS.filter(t=>t.id!==scope.id)
         .map(t=>financialMetricCatalog(t.findings).map(m=>m.id).filter(id=>!allowed.includes(id)))
         .filter(ids=>ids.length>0&&ids.length<=8);
       indirectOther=parts.some((part,i)=>!local[i]&&local.some((v,j)=>v&&j!==i)&&
         foreignCatalogs.some(ids=>matchStructuredMetricHints(part,ids).source==="paraphrase"));
     }
   }
   if(explicitOther||indirectOther)blockers.push("cross-scope-metrics");
 }
 // Reuse the existing unresolved-constraint gate so the UI and evidence
 // assessment cannot treat a recognized metric as the requested calculation.
 if(qualifiers.status==="clarify"&&!blockers.includes("unresolved-constraint"))blockers.push("unresolved-constraint");
 const status=readScope.status==="unsupported-action"||routing.decision==="unsupported"?"unsupported" as const:
   blockers.some(b=>b==="ambiguous-alternative"||b==="cross-scope-metrics"||b==="route-clarify"||b==="unresolved-constraint"||b==="unresolved-period"||b==="unresolved-unit"||b==="unit-mismatch"||b==="missing-metric")?"clarify" as const:
   "review" as const;
 return {schema:"financeos-structured-query-v1" as const,question,routing,
   readScope,qualifiers,metricHintSource,topicHints:hints,metricCatalog:catalog,metricCandidates:selected,constraint,parameters,
   status,blockers,notes,requiresUserConfirmation:true as const,
   executionAuthorized:false as const,semanticVerified:false as const,financialDataRead:false as const};
}
/** Lexical route only; absence of hints stays a route abstention. */
export function buildBaselineStructuredQuery(question:unknown,referenceDate:unknown){
 return buildStructuredQuery(question,referenceDate,{summary:INTENT_MARKER,evidenceIds:[baselineIntent(question)]});
}
