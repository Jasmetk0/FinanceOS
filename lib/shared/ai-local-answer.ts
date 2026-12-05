import {buildFinancialKnowledge} from "./ai-metric-grounding.ts";
import {METRIC_SELECTION_MARKER,renderMetricSelection} from "./ai-metric-selection.ts";
import {CHAT_ANALYSIS_QUESTIONS,validLocalQuestion,type LocalFinding,type LocalAnalysisQuestion} from "./local-analysis.ts";

// Narrow explicit Czech metric phrases. Never infer a number, a period,
// a ticker, or permission to read an additional scope from free text.
const rules:Readonly<Record<string,RegExp>>={
 "budget-gross":/\b(?:celkov[eé] p[rř][ií]jmy|p[rř][ií]jmy celkem)\b/u,
 "budget-income":/\bb[eě][zž]n[eé] p[rř][ií]jmy\b/u,
 "budget-gifts":/\bdary\b/u,
 "budget-interest":/\b[uú]roky\b/u,
 "budget-cashback":/\bcashback\b/u,
 "budget-expenses":/\b(?:v[yý]daje|[uú]trata|utratil[a]?)\b/u,
 "budget-net":/\b(?:cash flow|p[eě]ne[zž]n[ií] tok)\b/u,
 "budget-savings":/\bm[ií]ra [uú]spor\b/u,
 "portfolio-value":/\bhodnot[auy] (?:portfolia|investi[cč]n[ií]ch [uú][cč]t[uů])\b/u,
 "portfolio-deposits":/\b(?:celkov[eé]|hrub[eé]) vklady\b/u,
 "portfolio-withdrawals":/\bv[yý]b[eě]ry\b/u,
 "portfolio-net":/\b[cč]ist[eé] vklady\b/u,
 "portfolio-rewards":/\bextern[ií] odm[eě]ny\b/u,
 "portfolio-capital":/\bkapit[aá]l pro v[yý]po[cč]et v[yý]konnosti\b/u,
 "portfolio-profit":/\b(?:investi[cč]n[ií] zisk|investi[cč]n[ií] ztr[aá]t[auy])\b/u,
 "portfolio-rate":/\bjednoduch[aá] v[yý]nosnost\b/u,
 "position-value":/\bhodnot[auy] pozice\b/u,
 "position-pnl":/\bnerealizovan[yý] (?:zisk|v[yý]sledek)\b/u,
 "position-quantity":/\b(?:po[cč]et kus[uů]|mno[zž]stv[ií])\b/u,
 "goal-income":/\bc[ií]lov[yý] m[eě]s[ií][cč]n[ií] p[rř][ií]jem\b/u,
 "goal-rate":/\bm[ií]ra v[yý]b[eě]ru\b/u,
 "goal-capital":/\b(?:pot[rř]ebn[yý]|c[ií]lov[yý]) kapit[aá]l\b/u,
};
export function buildLocalAnswerPreview(question:unknown,topic:LocalAnalysisQuestion,evidence:readonly LocalFinding[]){
 const scope=CHAT_ANALYSIS_QUESTIONS.find(q=>q.id===topic);
 if(!validLocalQuestion(question)||!scope||evidence.length!==scope.findings.length||
    !scope.findings.every(id=>evidence.filter(e=>e.id===id).length===1))throw Error("Invalid local answer scope");
 const snapshot=buildFinancialKnowledge(evidence);
 // Matching is a presentation hint, not semantic comprehension. Preserve
 // every scoped finding, including caveats on facts not highlighted.
 const normalized=question.normalize("NFC").toLowerCase();
 const suggested=snapshot.facts.filter(f=>rules[f.id]?.test(normalized)).map(f=>f.id);
 const selected=suggested.length&&suggested.length<=8?renderMetricSelection({summary:METRIC_SELECTION_MARKER,evidenceIds:suggested},evidence):null;
 return {schema:"financeos-local-answer-preview-v1" as const,topic,question,
   mode:selected?"metric-highlight" as const:"scope-overview" as const,
   facts:selected?.facts??[],evidence:evidence.map(e=>({...e})),
   semanticVerified:false as const,partial:true as const,modelUsed:false as const,executionAuthorized:false as const};
}
