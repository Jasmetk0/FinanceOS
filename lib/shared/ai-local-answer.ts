import {buildFinancialKnowledge} from "./ai-metric-grounding.ts";
import {METRIC_SELECTION_MARKER,renderMetricSelection} from "./ai-metric-selection.ts";
import {CHAT_ANALYSIS_QUESTIONS,validLocalQuestion,type LocalFinding,type LocalAnalysisQuestion} from "./local-analysis.ts";

// Narrow explicit Czech metric phrases. Never infer a number, a period,
// a ticker, or permission to read an additional scope from free text.
const rules:Readonly<Record<string,RegExp>>={
 "budget-gross":/\b(?:celkove prijmy|prijmy celkem)\b/u,
 "budget-income":/\bbezne prijmy\b/u,
 "budget-gifts":/\bdary\b/u,
 "budget-interest":/\buroky\b/u,
 "budget-cashback":/\bcashback\b/u,
 "budget-expenses":/\b(?:vydaje|utrata|utratil[a]?)\b/u,
 "budget-net":/\b(?:cash flow|penezni tok)\b/u,
 "budget-savings":/\bmira uspor\b/u,
 "portfolio-value":/\bhodnot[auy] (?:portfolia|investicnich uctu)\b/u,
 "portfolio-deposits":/\b(?:celkove|hrube) vklady\b/u,
 "portfolio-withdrawals":/\bvybery\b/u,
 "portfolio-net":/\bciste vklady\b/u,
 "portfolio-rewards":/\bexterni odmeny\b/u,
 "portfolio-capital":/\bkapital pro vypocet vykonnosti\b/u,
 "portfolio-profit":/\b(?:investicni zisk|investicni ztrat[auy])\b/u,
 "portfolio-rate":/\bjednoducha vynosnost\b/u,
 "position-value":/\bhodnot[auy] pozice\b/u,
 "position-pnl":/\bnerealizovany (?:zisk|vysledek)\b/u,
 "position-quantity":/\b(?:pocet kusu|mnozstvi)\b/u,
 "goal-income":/\bcilovy mesicni prijem\b/u,
 "goal-rate":/\bmira vyberu\b/u,
 "goal-capital":/\b(?:potrebny|cilovy) kapital\b/u,
};
export function matchLocalMetricHints(question:string,allowedIds:readonly string[]){
 const normalized=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
 return allowedIds.filter(id=>rules[id]?.test(normalized));
}
export function buildLocalAnswerPreview(question:unknown,topic:LocalAnalysisQuestion,evidence:readonly LocalFinding[]){
 const scope=CHAT_ANALYSIS_QUESTIONS.find(q=>q.id===topic);
 if(!validLocalQuestion(question)||!scope||evidence.length!==scope.findings.length||
    !scope.findings.every(id=>evidence.filter(e=>e.id===id).length===1))throw Error("Invalid local answer scope");
 const snapshot=buildFinancialKnowledge(evidence);
 // Matching is a presentation hint, not semantic comprehension. Preserve
 // every scoped finding, including caveats on facts not highlighted.
 const suggested=matchLocalMetricHints(question,snapshot.facts.map(f=>f.id));
 const selected=suggested.length&&suggested.length<=8?renderMetricSelection({summary:METRIC_SELECTION_MARKER,evidenceIds:suggested},evidence):null;
 return {schema:"financeos-local-answer-preview-v1" as const,topic,question,
   mode:selected?"metric-highlight" as const:"scope-overview" as const,
   facts:selected?.facts??[],evidence:evidence.map(e=>({...e})),
   semanticVerified:false as const,partial:true as const,modelUsed:false as const,executionAuthorized:false as const};
}
