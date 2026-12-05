import {CHAT_ANALYSIS_QUESTIONS,validLocalQuestion,type LocalAnalysisQuestion} from "./local-analysis.ts";
import {suggestAiTopics} from "./ai-topic-routing.ts";

export const INTENT_MARKER="intent-routing-v1" as const;
export type RoutingDecision=LocalAnalysisQuestion|"clarify"|"unsupported";
const catalog=CHAT_ANALYSIS_QUESTIONS.map(q=>({
 id:q.id,label:q.label,
 prerequisite:q.id==="position"||q.id==="trades"?"ticker" as const:q.id==="simulation"?"simulation-inputs" as const:q.id==="goal-optimization"?"goal-scenario" as const:null,
}));
const allowed=new Set<string>([...catalog.map(q=>q.id),"clarify","unsupported"]);
export function intentCatalog(){return catalog.map(q=>({...q}));}
export function parseIntentDecision(raw:unknown):RoutingDecision{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Invalid intent decision");
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==2||r.summary!==INTENT_MARKER||!Array.isArray(r.evidenceIds)||
    r.evidenceIds.length!==1||typeof r.evidenceIds[0]!=="string"||!allowed.has(r.evidenceIds[0]))throw Error("Invalid intent decision");
 return r.evidenceIds[0] as RoutingDecision;
}
/** An advisory routing plan only. No URLs, SQL, execution or permissions
 * can be supplied by the model. The user must confirm the chosen scope. */
export function planIntentDecision(raw:unknown){
 const decision=parseIntentDecision(raw);
 const scope=catalog.find(t=>t.id===decision);
 return {schema:"financeos-intent-plan-v1" as const,decision,topic:scope?.id??null,
   prerequisite:scope?.prerequisite??null,requiresUserConfirmation:true as const,
   executionAuthorized:false as const,semanticVerified:false as const};
}
export function intentPrompt(question:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid question");
 const tools=catalog.map(({id,label})=>({id,label}));
 return 'Vyber jediné téma lokální finanční analýzy. Pokud je otázka nejasná nebo vyžaduje více témat, vyber clarify. Pokud požaduje nepodporovanou činnost (obchod, předpověď trhu, obecné téma), vyber unsupported. Neprováděj akce. Vrať pouze JSON s klíči "summary":"intent-routing-v1" a "evidenceIds":[jedno ID].\nNástroje: '+JSON.stringify(tools)+'\nOtázka: '+question;
}
/** Existing lexical router remains an independent baseline, not a permission
 * gate. Zero hints deliberately maps to unsupported, not a guessed scope. */
export function baselineIntent(question:unknown):RoutingDecision{
 if(!validLocalQuestion(question))throw Error("Invalid question");
 const hints=suggestAiTopics(question);
 return hints.length===1?hints[0].topic:hints.length>1?"clarify":"unsupported";
}
