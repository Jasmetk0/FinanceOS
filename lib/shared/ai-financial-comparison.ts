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
function recognize(question:string):{pair:Pair;reverse:boolean;periodText:string|null}|null{
 const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/ +/g," ");
 const b=/^jaky je rozdil mezi (celkovymi prijmy a cistymi vydaji|cistymi vydaji a celkovymi prijmy) (za posledni [1-3] uzavrene mesice|za poslednich [1-3] uzavrenych mesicu|od \d{4}-\d{2} do \d{4}-\d{2})[?.]?$/u.exec(q);
 if(b)return {pair:"budget",reverse:b[1].startsWith("cistymi"),periodText:b[2]};
 const p=/^jaky je rozdil mezi (hodnotou portfolia a cistymi vklady|cistymi vklady a hodnotou portfolia)[?.]?$/u.exec(q);
 return p?{pair:"portfolio",reverse:p[1].startsWith("cistymi"),periodText:null}:null;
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
 const route={summary:"intent-routing-v1",evidenceIds:[pair.scope]};
 const source=buildStructuredAnswerPreview(pair.source+(recognized.periodText?" "+recognized.periodText:""),referenceDate,route,rawReport);
 const a=source.rows.find(r=>r.id===left),b=source.rows.find(r=>r.id===right);
 if(source.status!=="values-review"||source.returnedValueCount!==2||source.rows.length!==2||
    (recognized.pair==="budget"&&source.assessment.period.state!=="exact-recorded-months")||
    !a||!b||a.unit!=="CZK"||b.unit!=="CZK"||a.findingId!==b.findingId||
    a.state!=="recorded-value"||b.state!=="recorded-value"||a.findingStatus!=="observed"||b.findingStatus!=="observed"||
    a.value===null||b.value===null)
   return {...base,...empty,status:"blocked" as const,reason:"source-not-verified-for-calculation" as const,metric,caveats};
 const x=cents(a.value),y=cents(b.value);
 if(x===null||y===null||x-y>limit||x-y< -limit)
   return {...base,...empty,status:"blocked" as const,reason:"invalid-or-out-of-range-operands" as const,metric,caveats};
 const diff=x-y;
 return {...base,status:"value-review" as const,reason:null,metric,caveats,
   signedDifference:money(diff),absoluteDifference:money(diff<0n?-diff:diff),
   relation:diff>0n?"first-greater" as const:diff<0n?"second-greater" as const:"equal" as const,
   months:recognized.pair==="budget"?[...source.assessment.period.recordedMonths]:[]};
}
