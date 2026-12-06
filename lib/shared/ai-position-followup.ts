import {validLocalQuestion} from "./local-analysis.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";
import {inspectStructuredReadScope} from "./ai-structured-read-scope.ts";
import {parsePositionSymbol} from "./ai-position-evidence.ts";
import {inspectPositionQuestionIdentity} from "./ai-position-question-identity.ts";
import {parsePositionUnitLanguage} from "./ai-compositional-position-goal-language.ts";
import {normalizeFinancialLanguage} from "./ai-compositional-budget-language.ts";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "./ai-unified-analysis.ts";

type Metric="position-value"|"position-quantity"|"position-pnl"|"position-value-per-unit";
type Meaning=NonNullable<ReturnType<typeof planUnifiedAnalysis>["semantic"]>;
const frames:readonly {metric:Metric;pattern:RegExp;rewrite:(ticker:string)=>string}[]=[
 {metric:"position-quantity",pattern:/^(?:a kolik mam kusu|a kolik kusu mam|a kolik mam akcii|a jaky je pocet kusu|a pocet kusu)[?.]?$/u,rewrite:t=>"Uveď počet kusů "+t+"."},
 {metric:"position-value",pattern:/^(?:a jaka je hodnota pozice|a kolik ma pozice hodnotu|a hodnota pozice)[?.]?$/u,rewrite:t=>"Ukaž hodnotu pozice "+t+"."},
 {metric:"position-pnl",pattern:/^(?:a jaky je nerealizovany vysledek|a jaky mam nerealizovany zisk|a nerealizovany vysledek)[?.]?$/u,rewrite:t=>"Jaký je nerealizovaný výsledek pozice "+t+"?"},
 {metric:"position-value-per-unit",pattern:/^(?:a jaka je (?:tedy )?hodnota jednoho kusu|a jaka je hodnota na jednu akcii|a kolik pripada na jeden kus)[?.]?$/u,rewrite:t=>"Hodnota pozice "+t+" na jeden kus?"}
];
// Only narrowly anchored canonical position questions, or the existing
// fully consuming position-unit grammar, may supply an identity. A loose
// uppercase token elsewhere in an otherwise reviewable question is not
// sufficient. Preserve raw ticker bytes; normalize language only.
function previousTicker(question:string){
 const unit=parsePositionUnitLanguage(question);
 if(unit)return unit.mentionedTicker&&/^[A-Z0-9]+(?:[._-][A-Z0-9]+)*$/u.test(unit.mentionedTicker)?unit.mentionedTicker:null;
 const canonical=/^(?:(?:ukaž |ukaz )?hodnot[au] pozice |jaká je hodnota pozice |jaka je hodnota pozice |uveď počet kusů |uved pocet kusu |jaký je nerealizovaný výsledek pozice |jaky je nerealizovany vysledek pozice )([A-Z0-9]+(?:[._-][A-Z0-9]+)*)[?.]?$/iu.exec(question.replace(/ +/g," "));
 if(!canonical)return null;
 // Terminal punctuation is outside the capture; no identifier rewriting.
 const raw=canonical[1];
 if(!/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(raw))return null;
 return parsePositionSymbol(raw);
}
/** Context is supplied explicitly by the caller, not loaded from a chat.
 * No prior answers, values, evidence, routes or confirmations are read.
 * Only one same-reference-date anchor is considered. */
export function planPositionFollowup(question:unknown,referenceDate:string,previousQuestion:unknown,previousReferenceDate:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid position followup question");
 inspectQuestionPeriod(question,referenceDate);
 const base={schema:"financeos-position-followup-plan-v1" as const,question,referenceDate,
   financialDataRead:false as const,financialDataFetched:false as const,executionAuthorized:false as const,
   semanticVerified:false as const,contextAuthenticityVerified:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 const empty={resolvedQuestion:null,previousQuestion:null,mentionedTicker:null,metricId:null,semantic:null as Meaning|null,requiredReports:[] as string[],requiredConfirmations:[] as string[]};
 const command=question.replace(/^a +/iu,"");
 if(inspectStructuredReadScope(question).status==="unsupported-action"||
    (command!==question&&validLocalQuestion(command)&&inspectStructuredReadScope(command).status==="unsupported-action"))
   return {...base,...empty,status:"unsupported" as const,reason:"explicit-action" as const};
 const matches=frames.filter(f=>f.pattern.test(normalizeFinancialLanguage(question)));
 if(matches.length!==1)return {...base,...empty,status:"clarify" as const,reason:"unsupported-followup" as const};
 if(!validLocalQuestion(previousQuestion)||previousReferenceDate!==referenceDate)
   return {...base,...empty,status:"clarify" as const,reason:"missing-or-stale-context" as const};
 const prior=planUnifiedAnalysis(previousQuestion,referenceDate);
 const ticker=previousTicker(previousQuestion);
 if(prior.status!=="review"||prior.requiredReports.length!==1||prior.requiredReports[0]!=="position"||
    prior.semantic?.period.kind!=="recorded-snapshot"||!ticker||prior.semantic.identity.mentionedTicker!==ticker||
    inspectPositionQuestionIdentity(previousQuestion,ticker).status!=="consistent")
   return {...base,...empty,status:"clarify" as const,reason:"unresolved-position-context" as const};
 const frame=matches[0],resolvedQuestion=frame.rewrite(ticker);
 const plan=planUnifiedAnalysis(resolvedQuestion,referenceDate);
 if(plan.status!=="review"||!plan.semantic||plan.requiredReports.length!==1||plan.requiredReports[0]!=="position"||
    plan.semantic.requests.length!==1||plan.semantic.requests[0].operation.id!==frame.metric||
    inspectPositionQuestionIdentity(resolvedQuestion,ticker).status!=="consistent")
   return {...base,...empty,status:"clarify" as const,reason:"unresolved-rewrite" as const};
 return {...base,status:"review" as const,reason:null,previousQuestion,resolvedQuestion,mentionedTicker:ticker,
   metricId:frame.metric,semantic:plan.semantic,requiredReports:[...plan.requiredReports],requiredConfirmations:[...plan.requiredConfirmations]};
}
function ownValue(object:unknown,key:string):unknown{
 if(!object||typeof object!=="object")return undefined;
 const descriptor=Object.getOwnPropertyDescriptor(object,key);
 return descriptor&&"value" in descriptor?descriptor.value:undefined;
}
/** Replan on every call. Explicit fresh declaration binds current and
 * previous questions, date and ticker before reading any report. The
 * resolved question may be supplied as the next explicit anchor, but
 * neither a prior preview nor this proposal grants authority. */
export function buildPositionFollowupPreview(question:unknown,referenceDate:string,previousQuestion:unknown,previousReferenceDate:unknown,reports:Partial<Record<"position",unknown>>={},declaration:unknown=null){
 const plan=planPositionFollowup(question,referenceDate,previousQuestion,previousReferenceDate);
 const base={schema:"financeos-position-followup-preview-v1" as const,plan,
   executionAuthorized:false as const,financialDataFetched:false as const,sourceAuthenticityVerified:false as const,
   contextAuthenticityVerified:false as const,semanticVerified:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 if(plan.status!=="review"||!plan.resolvedQuestion||!plan.mentionedTicker)
   return {...base,status:plan.status,reason:plan.reason,result:null};
 if(ownValue(declaration,"question")!==question||ownValue(declaration,"previousQuestion")!==previousQuestion||
    ownValue(declaration,"referenceDate")!==referenceDate)
   return {...base,status:"blocked" as const,reason:"followup-declaration-unconfirmed" as const,result:null};
 const ticker=parsePositionSymbol(ownValue(declaration,"ticker"));
 if(ticker!==plan.mentionedTicker)
   return {...base,status:"blocked" as const,reason:"followup-ticker-unconfirmed-or-conflicting" as const,result:null};
 const scope=ownValue(declaration,"scope");
 if(plan.requiredConfirmations.includes("scope")&&scope!=="position")
   return {...base,status:"blocked" as const,reason:"canonical-scope-unconfirmed" as const,result:null};
 const preview=buildUnifiedAnalysisPreview(plan.resolvedQuestion,referenceDate,reports,{scope,ticker});
 return {...base,status:preview.status,reason:preview.reason,result:preview.result};
}
