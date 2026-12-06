import {planFinancialConversationTurn} from "./ai-financial-conversation.ts";
import {inspectQuestionParameters} from "./ai-question-parameters.ts";
import {inspectStructuredQualifiers} from "./ai-structured-qualifiers.ts";
import {buildStructuredQuery} from "./ai-structured-query.ts";
import {INTENT_MARKER} from "./ai-intent-plan.ts";
import {normalizeFinancialLanguage} from "./ai-compositional-budget-language.ts";

// Narrow first advisory surface: only canonical metric names, not derived
// arithmetic, ticker, period, report routes or an executable rewrite.
const labels={
 "budget-gross":"celkové příjmy včetně všech příjmových složek",
 "budget-income":"běžné příjmy","budget-gifts":"evidované dary",
 "budget-interest":"úrokové příjmy","budget-cashback":"evidovaný cashback",
 "budget-expenses":"čisté výdaje","budget-net":"čisté peněžní saldo",
 "budget-savings":"míra úspor",
 "portfolio-value":"evidovaná hodnota portfolia","portfolio-deposits":"celkové vklady",
 "portfolio-withdrawals":"celkové výběry","portfolio-net":"čisté vklady",
 "portfolio-rewards":"externí odměny","portfolio-capital":"kapitál pro výpočet výkonnosti",
 "portfolio-profit":"evidovaný investiční výsledek","portfolio-rate":"jednoduchá výnosnost",
 "position-value":"evidovaná hodnota pozice","position-quantity":"počet evidovaných kusů pozice",
 "position-pnl":"nerealizovaný výsledek pozice","goal-income":"cílový měsíční příjem",
 "goal-rate":"uložená míra výběru","goal-capital":"potřebný kapitál"
} as const;
type Candidate=keyof typeof labels;
const scopes=["budget","portfolio","position","goal"] as const;
const isCandidate=(x:unknown):x is Candidate=>typeof x==="string"&&Object.hasOwn(labels,x);
export function inspectFinancialSemanticAdviceEligibility(question:unknown,referenceDate:string,context:unknown=null){
 const plan=planFinancialConversationTurn(question,referenceDate,context);
 if(plan.status==="review")return {eligible:false,reason:"deterministic-priority" as const};
 if(plan.status!=="clarify"||plan.attemptedMode!=="single"||plan.reason!=="unresolved-canonical-request")
   return {eligible:false,reason:"protected-plan" as const};
 const parameters=inspectQuestionParameters(plan.question,referenceDate);
 if(parameters.period.status!=="unspecified"||parameters.units.status!=="unspecified"||
    inspectStructuredQualifiers(plan.question).status==="clarify")
   return {eligible:false,reason:"protected-parameters" as const};
 const normalized=normalizeFinancialLanguage(plan.question);
 // A deliberately narrow first surface. These guards are not exhaustive
 // semantic detection; even an eligible proposal never supplies authority.
 if(/(?:[,;:!?].+[a-z0-9]|\b(?:a|nebo|anebo|ci|ne|nikoli|nikoliv|nechci|bez|jen|pouze|vyhradne|krome|vyjma|pokud|jestlize)\b)/u.test(normalized))
   return {eligible:false,reason:"protected-language" as const};
 const drafts=scopes.map(scope=>buildStructuredQuery(plan.question,referenceDate,{summary:INTENT_MARKER,evidenceIds:[scope]}));
 if(drafts.some(d=>d.constraint?.kind!=="ordinary"||d.metricCandidates.length>0||
      d.blockers.some(b=>b!=="missing-metric"&&b!=="manual-prerequisite")))
   return {eligible:false,reason:"protected-catalog" as const};
 return {eligible:true,reason:"unresolved-standalone" as const};
}
/** A separate, value-free clarification suggestion. Never accepts report
 * objects, a proposed route, a rewritten question, or model-authored text.
 * The deterministic session remains responsible for every new user turn. */
export function buildFinancialSemanticAdvice(question:unknown,referenceDate:string,context:unknown=null,rawCandidate:unknown=null){
 const eligibility=inspectFinancialSemanticAdviceEligibility(question,referenceDate,context);
 const base={schema:"financeos-financial-semantic-advice-v1" as const,eligibility,
   candidate:null as Candidate|null,text:null as string|null,
   semanticVerified:false as const,executionAuthorized:false as const,financialDataRead:false as const,
   financialDataFetched:false as const,requiresNewUserQuestion:true as const,requiresUserConfirmation:true as const,
   deployable:false as const};
 if(!eligibility.eligible)return {...base,status:"suppressed" as const};
 if(!isCandidate(rawCandidate))return {...base,status:"abstain" as const};
 return {...base,status:"suggestion" as const,candidate:rawCandidate,
   text:"Máš na mysli tento údaj: "+labels[rawCandidate]+"? Pokud ano, polož prosím novou úplnou otázku."};
}
