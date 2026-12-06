import {projectCanonicalMeaning,projectDerivedMeaning,assertCanonicalMeaningRows} from "./ai-unified-semantics.ts";
import {validLocalQuestion} from "./local-analysis.ts";
import {parseIntentDecision,INTENT_MARKER} from "./ai-intent-plan.ts";
import {buildStructuredQuery} from "./ai-structured-query.ts";
import {buildStructuredAnswerPreview} from "./ai-structured-answer.ts";
import {planDerivedOperation,buildDerivedOperationPreview} from "./ai-derived-dispatch.ts";
import {parsePositionSymbol} from "./ai-position-evidence.ts";
import {inspectPositionQuestionIdentity} from "./ai-position-question-identity.ts";

const scopes=["budget","portfolio","position","goal"] as const;
type Scope=typeof scopes[number];
type Reports=Partial<Record<Scope,unknown>>;
type Confirmations={scope?:unknown;ticker?:unknown;goalContext?:unknown};
const isScope=(v:unknown):v is Scope=>scopes.some(s=>s===v);
const routeFor=(scope:Scope)=>({summary:INTENT_MARKER,evidenceIds:[scope]});
/** Pure advisory planner. An explicit routing proposal is never widened.
 * Automatic canonical routing requires exactly one reviewable catalog.
 * This is a bounded lexical heuristic, not semantic verification. */
export function planUnifiedAnalysis(question:unknown,referenceDate:string,route?:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid unified question");
 const proposed=route===undefined?null:parseIntentDecision(route);
 const derived=planDerivedOperation(question,referenceDate);
 const base={schema:"financeos-unified-analysis-plan-v1" as const,question,referenceDate,
   financialDataRead:false as const,financialDataFetched:false as const,executionAuthorized:false as const,
   semanticVerified:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 const empty={mode:null,requiredReports:[] as Scope[],requiredConfirmations:[] as string[],canonical:null,derived:null,semantic:null};
 if(derived.status==="unsupported"||proposed==="unsupported")
   return {...base,...empty,status:"unsupported" as const,reason:"explicit-action-or-route-abstention" as const};
 if(proposed==="clarify")return {...base,...empty,status:"clarify" as const,reason:"route-abstention" as const};
 if(derived.status==="review"&&derived.operation){
   if(proposed!==null&&(derived.requiredReports.length!==1||proposed!==derived.requiredReports[0]))
     return {...base,...empty,status:"clarify" as const,reason:"derived-route-conflict" as const};
   if(!derived.semantic.meaning)throw Error("Missing derived meaning");
   const semantic=projectDerivedMeaning(derived.semantic.meaning);
   return {...base,status:"review" as const,reason:null,mode:"derived" as const,
     requiredReports:derived.requiredReports,requiredConfirmations:derived.requiredConfirmations,canonical:null,derived,semantic};
 }
 // An explicitly recognized but unresolved derived request never falls
 // through to a simpler recorded metric answer.
 if(derived.reason!=="unrecognized-operation")
   return {...base,...empty,status:"clarify" as const,reason:derived.reason};
 if(proposed!==null&&!isScope(proposed))
   return {...base,...empty,status:"blocked" as const,reason:"unsupported-catalog" as const};
 const plans=(proposed===null?scopes:[proposed]).map(scope=>({scope,plan:buildStructuredQuery(question,referenceDate,routeFor(scope))}));
 const candidates=plans.filter(({plan})=>plan.status==="review"&&plan.metricCandidates.length>0);
 if(candidates.length!==1)return {...base,...empty,status:"clarify" as const,reason:candidates.length?"ambiguous-catalog" as const:"unresolved-canonical-request" as const};
 const {scope,plan}=candidates[0];
 // Only the evidence layer may resolve a period or confirmed ticker.
 if(plan.blockers.some(b=>b!=="period-unverified"&&b!=="manual-prerequisite"))
   return {...base,...empty,status:"clarify" as const,reason:"unresolved-canonical-request" as const};
 const semantic=projectCanonicalMeaning(scope,plan);
 return {...base,status:"review" as const,reason:null,mode:"canonical" as const,
   requiredReports:[scope],requiredConfirmations:scope==="position"?["scope","ticker"]:["scope"],
   canonical:{scope,routingSource:proposed===null?"unique-catalog" as const:"explicit-proposal" as const,plan},derived:null,semantic};
}

/** One read-only entry point. Plans are rebuilt rather than accepted from
 * callers; canonical scope confirmation is separate from route proposal.
 * Derived previews preserve their existing confirmation contracts. */
export function buildUnifiedAnalysisPreview(question:unknown,referenceDate:string,reports:Reports={},confirmations:Confirmations={},route?:unknown){
 const plan=planUnifiedAnalysis(question,referenceDate,route);
 const base={schema:"financeos-unified-analysis-preview-v1" as const,plan,executionAuthorized:false as const,
   financialDataFetched:false as const,sourceAuthenticityVerified:false as const,
   semanticVerified:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 if(plan.status!=="review")return {...base,status:plan.status,reason:plan.reason,result:null};
 if(plan.mode==="derived"){
   const dispatch=buildDerivedOperationPreview(question,referenceDate,reports,confirmations);
   return {...base,status:dispatch.status,reason:dispatch.reason,result:dispatch.result};
 }
 if(plan.mode!=="canonical"||!plan.canonical)throw Error("Inconsistent unified analysis plan");
 const scope=plan.canonical.scope;
 if(confirmations.scope!==scope)return {...base,status:"blocked" as const,reason:"canonical-scope-unconfirmed" as const,result:null};
 let ticker:string|null=null;
 if(scope==="position"){
   ticker=parsePositionSymbol(confirmations.ticker);
   if(!ticker)return {...base,status:"blocked" as const,reason:"ticker-unconfirmed" as const,result:null};
   if(inspectPositionQuestionIdentity(question,ticker).status!=="consistent")
     return {...base,status:"blocked" as const,reason:"ticker-conflict" as const,result:null};
 }
 const report=Object.hasOwn(reports,scope)?reports[scope]:null;
 if(report==null)return {...base,status:"blocked" as const,reason:"missing-report" as const,result:null};
 const result=buildStructuredAnswerPreview(question,referenceDate,routeFor(scope),report,ticker);
 if(!plan.semantic)throw Error("Missing canonical meaning");
 assertCanonicalMeaningRows(plan.semantic,result.rows);
 return {...base,status:result.status,reason:null,result};
}
