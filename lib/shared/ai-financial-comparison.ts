import {validLocalQuestion} from "./local-analysis.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";
import {buildStructuredAnswerPreview} from "./ai-structured-answer.ts";

const pairs={
 budget:{scope:"budget",left:"budget-gross",right:"budget-expenses",source:"Celkové příjmy a čisté výdaje",label:"Celkové příjmy vs. čisté výdaje"},
 portfolio:{scope:"portfolio",left:"portfolio-value",right:"portfolio-net",source:"Hodnota portfolia a čisté vklady",label:"Evidovaná hodnota portfolia vs. čisté vklady"}
} as const;
type Pair=keyof typeof pairs;
const limit=9007199254740991n;
function cents(raw:string){
 if(!/^-?\d{1,15}(?:\.\d{1,2})?$/.test(raw))return null;
 const [whole,fraction=""]=raw.replace(/^-/,"").split(".");
 const n=(BigInt(whole)*100n+BigInt(fraction.padEnd(2,"0")))*(raw.startsWith("-")?-1n:1n);
 return n>limit||n< -limit?null:n;
}
function money(n:bigint){
 const abs=n<0n?-n:n;
 return (n<0n?"-":"")+String(abs/100n)+"."+String(abs%100n).padStart(2,"0");
}
type Recognized={pair:Pair;reverse:boolean;periodText:string|null};
function recognize(question:string):Recognized|null{
 const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/ +/g," ");
 const b=/^jaky je rozdil mezi (celkovymi prijmy a cistymi vydaji|cistymi vydaji a celkovymi prijmy) (za posledni [1-3] uzavrene mesice|za poslednich [1-3] uzavrenych mesicu|od \d{4}-\d{2} do \d{4}-\d{2})[?.]?$/u.exec(q);
 if(b)return {pair:"budget",reverse:b[1].startsWith("cistymi"),periodText:b[2]};
 const directional=/^o kolik (?:korun|kc) (?:prevysuji|presahuji) (celkove prijmy ciste vydaje|ciste vydaje celkove prijmy) (za posledni [1-3] uzavrene mesice|za poslednich [1-3] uzavrenych mesicu|od \d{4}-\d{2} do \d{4}-\d{2})[?.]?$/u.exec(q);
 if(directional)return {pair:"budget",reverse:directional[1].startsWith("ciste"),periodText:directional[2]};
 const difference=/^o kolik (?:kc|korun) se lisi (celkove prijmy od cistych vydaju|ciste vydaje od celkovych prijmu) (za posledni [1-3] uzavrene mesice|za poslednich [1-3] uzavrenych mesicu|od \d{4}-\d{2} do \d{4}-\d{2})[?.]?$/u.exec(q);
 if(difference)return {pair:"budget",reverse:difference[1].startsWith("ciste"),periodText:difference[2]};
 if(/^jaky korunovy rozdil ma (?:evidovana )?hodnota portfolia oproti cistym vkladum[?.]?$/u.test(q))return {pair:"portfolio",reverse:false,periodText:null};
 const p=/^jaky je rozdil mezi (hodnotou portfolia a cistymi vklady|cistymi vklady a hodnotou portfolia)[?.]?$/u.exec(q);
 return p?{pair:"portfolio",reverse:p[1].startsWith("cistymi"),periodText:null}:null;
}
// Resolve both operands from a single validated snapshot. Keep the
// numeric source values private to the calculation functions.
function readComparisonOperands(recognized:Recognized,referenceDate:string,rawReport:unknown){
 const pair=pairs[recognized.pair];
 const left=recognized.reverse?pair.right:pair.left;
 const right=recognized.reverse?pair.left:pair.right;
 const route={summary:"intent-routing-v1",evidenceIds:[pair.scope]};
 const source=buildStructuredAnswerPreview(pair.source+(recognized.periodText?" "+recognized.periodText:""),referenceDate,route,rawReport);
 const a=source.rows.find(r=>r.id===left),b=source.rows.find(r=>r.id===right);
 if(source.status!=="values-review"||source.returnedValueCount!==2||source.rows.length!==2||
    (recognized.pair==="budget"&&source.assessment.period.state!=="exact-recorded-months")||
    !a||!b||a.unit!=="CZK"||b.unit!=="CZK"||a.findingId!==b.findingId||
    a.state!=="recorded-value"||b.state!=="recorded-value"||a.findingStatus!=="observed"||b.findingStatus!=="observed"||
    a.value===null||b.value===null)
   return {ok:false as const,reason:"source-not-verified-for-calculation" as const};
 const x=cents(a.value),y=cents(b.value);
 if(x===null||y===null||x-y>limit||x-y< -limit)
   return {ok:false as const,reason:"invalid-or-out-of-range-operands" as const};
 return {ok:true as const,x,y,months:recognized.pair==="budget"?[...source.assessment.period.recordedMonths]:[]};
}

/** Isolated comparison of explicitly named compatible metrics from one
 * report. Direction follows question order; the magnitude is nonnegative.
 * Never equate value minus net contributions with investment profit. */
export function buildFinancialComparisonPreview(question:unknown,referenceDate:string,rawReport:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid financial comparison question");
 inspectQuestionPeriod(question,referenceDate);
 const recognized=recognize(question);
 const base={schema:"financeos-financial-comparison-v1" as const,question,
   sourceAuthenticityVerified:false as const,completeCoverageVerified:false as const,
   semanticVerified:false as const,executionAuthorized:false as const,
   requiresUserConfirmation:true as const,modelUsed:false as const,financialDataFetched:false as const};
 const empty={signedDifference:null,absoluteDifference:null,relation:null,months:[] as string[]};
 if(!recognized)return {...base,...empty,status:"clarify" as const,reason:"unsupported-or-unspecified-request" as const,metric:null,caveats:[] as string[]};
 const pair=pairs[recognized.pair];
 const left=recognized.reverse?pair.right:pair.left;
 const right=recognized.reverse?pair.left:pair.right;
 const metric={id:recognized.pair+"-recorded-comparison",sourceMetricIds:[left,right],label:pair.label,unit:"CZK" as const,origin:"calculated" as const,formula:"first metric minus second metric" as const};
 const caveats=recognized.pair==="budget"?[
   "Porovnání vychází pouze z evidovaných osobních CZK toků ve shodném období.",
   "Rozdíl není potvrzený stav hotovosti ani důkaz úplnosti transakcí."
 ]:[
   "Porovnání vychází z evidované hodnoty investičních účtů a čistých vkladů, nikoli celého majetku.",
   "Rozdíl není investiční zisk, výnosnost ani daňový základ: nezohledňuje samostatně externí odměny."
 ];
 if(recognized.periodText&&inspectQuestionPeriod(recognized.periodText,referenceDate).status!=="recognized")
   return {...base,...empty,status:"clarify" as const,reason:"unresolved-period" as const,metric,caveats};
 const operands=readComparisonOperands(recognized,referenceDate,rawReport);
 if(!operands.ok)return {...base,...empty,status:"blocked" as const,reason:operands.reason,metric,caveats};
 const {x,y}=operands;
 const diff=x-y;
 return {...base,status:"value-review" as const,reason:null,metric,caveats,
   signedDifference:money(diff),absoluteDifference:money(diff<0n?-diff:diff),
   relation:diff>0n?"first-greater" as const:diff<0n?"second-greater" as const:"equal" as const,
   months:operands.months};
}

function recognizeRelative(question:string):Recognized|null{
 const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/ +/g," ");
 // Explicit direction: "A vůči B" means B is the denominator.
 const b=/^jaky je relativni rozdil (celkovych prijmu vuci cistym vydajum|cistych vydaju vuci celkovym prijmum) (za posledni [1-3] uzavrene mesice|za poslednich [1-3] uzavrenych mesicu|od \d{4}-\d{2} do \d{4}-\d{2})[?.]?$/u.exec(q);
 if(b)return {pair:"budget",reverse:b[1].startsWith("cistych"),periodText:b[2]};
 const directional=/^o kolik procent (?:je (?:evidovana )?hodnota portfolia vyssi nez ciste vklady|jsou ciste vklady vyssi nez (?:evidovana )?hodnota portfolia)[?.]?$/u.exec(q);
 if(directional)return {pair:"portfolio",reverse:directional[0].includes("jsou ciste vklady"),periodText:null};
 const budgetDirectional=/^o kolik procent jsou (celkove prijmy|ciste vydaje) (?:nizsi|vyssi) nez (ciste vydaje|celkove prijmy) (za posledni [1-3] uzavrene mesice|za poslednich [1-3] uzavrenych mesicu|od \d{4}-\d{2} do \d{4}-\d{2})[?.]?$/u.exec(q);
 if(budgetDirectional&&budgetDirectional[1]!==budgetDirectional[2])return {pair:"budget",reverse:budgetDirectional[1]==="ciste vydaje",periodText:budgetDirectional[3]};
 if(/^jaky je procentni rozdil (?:evidovane )?hodnoty portfolia ve vztahu k cistym vkladum[?.]?$/u.test(q))return {pair:"portfolio",reverse:false,periodText:null};
 const p=/^jaky je relativni rozdil (hodnoty portfolia vuci cistym vkladum|cistych vkladu vuci hodnote portfolia)[?.]?$/u.exec(q);
 return p?{pair:"portfolio",reverse:p[1].startsWith("cistych"),periodText:null}:null;
}

/** Relative comparison, not a time-series change or investment return.
 * Positive baseline is mandatory, and neither operand may be negative.
 * Round exactly once to two decimal percentage places. */
export function buildRelativeFinancialComparisonPreview(question:unknown,referenceDate:string,rawReport:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid relative comparison question");
 inspectQuestionPeriod(question,referenceDate);
 const recognized=recognizeRelative(question);
 const base={schema:"financeos-relative-financial-comparison-v1" as const,question,
   sourceAuthenticityVerified:false as const,completeCoverageVerified:false as const,
   semanticVerified:false as const,executionAuthorized:false as const,
   requiresUserConfirmation:true as const,modelUsed:false as const,financialDataFetched:false as const,
   rounding:"half-away-from-zero-to-two-percent-decimals" as const};
 const empty={relativeDifferencePct:null,relation:null,months:[] as string[]};
 if(!recognized)return {...base,...empty,status:"clarify" as const,reason:"unsupported-or-unspecified-request" as const,metric:null,caveats:[] as string[]};
 const pair=pairs[recognized.pair],left=recognized.reverse?pair.right:pair.left,right=recognized.reverse?pair.left:pair.right;
 const metric={id:recognized.pair+"-relative-comparison",sourceMetricIds:[left,right],baselineMetricId:right,unit:"percent" as const,origin:"calculated" as const,formula:"(first metric - baseline metric) / baseline metric * 100" as const};
 const caveats=[
   "Procentní rozdíl je vztažen výhradně ke druhé metrice; při obrácení pořadí se změní základna.",
   "Jde o porovnání evidovaných hodnot, nikoli změnu v čase, investiční výnosnost nebo důkaz úplnosti evidence.",
   ...(recognized.pair==="portfolio"?["Rozdíl vůči čistým vkladům nezohledňuje samostatně externí odměny."]:["Rozdíl vůči výdajům nebo příjmům není míra úspor."])
 ];
 if(recognized.periodText&&inspectQuestionPeriod(recognized.periodText,referenceDate).status!=="recognized")
   return {...base,...empty,status:"clarify" as const,reason:"unresolved-period" as const,metric,caveats};
 const operands=readComparisonOperands(recognized,referenceDate,rawReport);
 if(!operands.ok)return {...base,...empty,status:"blocked" as const,reason:operands.reason,metric,caveats};
 const {x,y}=operands;
 if(y<=0n||x<0n)return {...base,...empty,status:"blocked" as const,reason:"nonpositive-baseline-or-negative-operand" as const,metric,caveats};
 const diff=x-y;
 const numerator=(diff<0n?-diff:diff)*10000n;
 const rounded=numerator/y+(2n*(numerator%y)>=y?1n:0n);
 if(rounded>limit)return {...base,...empty,status:"blocked" as const,reason:"invalid-or-out-of-range-operands" as const,metric,caveats};
 return {...base,status:"value-review" as const,reason:null,metric,caveats,
   relativeDifferencePct:money(diff<0n?-rounded:rounded),
   relation:diff>0n?"first-greater" as const:diff<0n?"second-greater" as const:"equal" as const,
   months:operands.months};
}

/** Pure route metadata, sharing the exact grammar of each calculator. */
export function recognizeComparisonOperation(question:string){
 const match=recognize(question);
 return match?{id:match.pair+"-recorded-comparison",scope:match.pair,periodText:match.periodText}:null;
}
export function recognizeRelativeComparisonOperation(question:string){
 const match=recognizeRelative(question);
 return match?{id:match.pair+"-relative-comparison",scope:match.pair,periodText:match.periodText}:null;
}
