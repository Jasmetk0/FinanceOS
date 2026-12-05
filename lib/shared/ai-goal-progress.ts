import {validLocalQuestion,parseLocalAnalysis} from "./local-analysis.ts";
import {GOAL_ANALYSIS_SCHEMA} from "./ai-goal-evidence.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";
import {buildStructuredAnswerPreview} from "./ai-structured-answer.ts";

const operations={
 progress:{id:"goal-capital-progress",unit:"percent",formula:"portfolio-value / goal-capital * 100",label:"Kapitálové pokrytí cíle"},
 remaining:{id:"goal-capital-remaining",unit:"CZK",formula:"max(goal-capital - portfolio-value, 0)",label:"Zbývající kapitál do cíle"},
 surplus:{id:"goal-capital-surplus",unit:"CZK",formula:"max(portfolio-value - goal-capital, 0)",label:"Kapitál nad cílem"}
} as const;
type Operation=keyof typeof operations;
const limit=9007199254740991n;
const caveats=[
 "Pouze aritmetické porovnání evidované hodnoty investičních účtů s deklarovaným kapitálovým cílem v dnešních Kč.",
 "Nejde o celé čisté jmění, dostupnou hotovost, pravděpodobnost dosažení cíle ani udržitelný plán výběrů.",
 "Shodu uživatelského kontextu a srovnatelnost podkladů potvrzuje volající; report portfolia neobsahuje ověřitelný čas ocenění."
];
function recognize(question:string):Operation|null{
 const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/ +/g," ");
 if(/^(?:kolik procent kapitaloveho cile pokryva evidovana hodnota portfolia|jake je procentualni pokryti kapitaloveho cile hodnotou portfolia|kolik procent (?:meho )?potrebneho kapitalu tvori evidovana hodnota portfolia|jakou procentni cast kapitaloveho cile predstavuje evidovana hodnota portfolia)[?.]?$/u.test(q))return "progress";
 if(/^(?:kolik kapitalu chybi do cile pri evidovane hodnote portfolia|jaky kapital zbyva do cile pri evidovane hodnote portfolia|kolik (?:kc|korun) mi schazi do kapitaloveho cile, kdyz pocitam evidovanou hodnotu portfolia|jaka castka jeste chybi k potrebnemu kapitalu po odecteni evidovane hodnoty portfolia)[?.]?$/u.test(q))return "remaining";
 if(/^(?:kolik kapitalu je nad cilem pri evidovane hodnote portfolia|jaky je prebytek kapitalu nad cilem pri evidovane hodnote portfolia|o kolik (?:korun|kc) evidovana hodnota portfolia prekracuje kapitalovy cil)[?.]?$/u.test(q))return "surplus";
 return null;
}
function cents(raw:string){
 if(!/^\d{1,15}(?:\.\d{1,2})?$/.test(raw))return null;
 const [whole,fraction=""]=raw.split(".");
 const value=BigInt(whole)*100n+BigInt(fraction.padEnd(2,"0"));
 return value>limit?null:value;
}
function fixed(value:bigint){return String(value/100n)+"."+String(value%100n).padStart(2,"0");}
const contextToken="same-user-current-czk-goal-comparison";
/** Isolated, explicitly confirmed cross-report arithmetic. This token is
 * a caller declaration, NOT authorization or proof of ownership/freshness.
 * The existing single-report structured answer path remains unchanged. */
export function buildGoalProgressPreview(question:unknown,referenceDate:string,portfolioReport:unknown,goalReport:unknown,confirmedContext:unknown=null){
 if(!validLocalQuestion(question))throw Error("Invalid goal progress question");
 inspectQuestionPeriod(question,referenceDate);
 const op=recognize(question);
 const base={schema:"financeos-goal-progress-v1" as const,question,caveats:[...caveats],
   sourceAuthenticityVerified:false as const,completeCoverageVerified:false as const,
   portfolioValuationDateVerified:false as const,sharedContextVerified:false as const,
   semanticVerified:false as const,executionAuthorized:false as const,requiresUserConfirmation:true as const,
   modelUsed:false as const,financialDataFetched:false as const};
 const empty={value:null,relation:null};
 if(!op)return {...base,...empty,status:"clarify" as const,reason:"unsupported-request" as const,metric:null,contextDeclared:false};
 const metric={...operations[op],sourceMetricIds:["portfolio-value","goal-capital"],origin:"calculated" as const};
 if(confirmedContext!==contextToken)return {...base,...empty,status:"blocked" as const,reason:"comparison-context-unconfirmed" as const,metric,contextDeclared:false};
 const declared={...base,metric,contextDeclared:true};
 if(portfolioReport==null||goalReport==null)return {...declared,...empty,status:"blocked" as const,reason:"missing-report" as const};
 // Freeze both reports before any calculations. Validate the goal date
 // against the caller's reference; portfolio v1 has no equivalent date.
 const snapshot=structuredClone({portfolioReport,goalReport});
 const goal=parseLocalAnalysis(snapshot.goalReport,GOAL_ANALYSIS_SCHEMA);
 const horizon=goal.findings.find(f=>f.id==="goal-horizon");
 if(!horizon?.detail.startsWith("Referenční den UTC: "+referenceDate+". "))
   return {...declared,...empty,status:"blocked" as const,reason:"goal-reference-date-mismatch" as const};
 const portfolio=buildStructuredAnswerPreview("Hodnota portfolia?",referenceDate,{summary:"intent-routing-v1",evidenceIds:["portfolio"]},snapshot.portfolioReport);
 const target=buildStructuredAnswerPreview("Potřebný kapitál?",referenceDate,{summary:"intent-routing-v1",evidenceIds:["goal"]},goal);
 function operand(source:ReturnType<typeof buildStructuredAnswerPreview>,id:string,findingId:string){
   const row=source.rows[0];
   return source.status==="values-review"&&source.returnedValueCount===1&&source.rows.length===1&&row?.id===id&&row.findingId===findingId&&row.unit==="CZK"&&row.state==="recorded-value"&&row.findingStatus==="observed"&&row.value!==null?cents(row.value):null;
 }
 const current=operand(portfolio,"portfolio-value","portfolio-capital");
 const required=operand(target,"goal-capital","goal-capital");
 if(current===null||required===null||required<=0n)return {...declared,...empty,status:"blocked" as const,reason:"source-not-verified-for-calculation" as const};
 const diff=current-required;
 const numerator=current*10000n;
 const progress=numerator/required+(2n*(numerator%required)>=required?1n:0n);
 const value=op==="progress"?progress:op==="remaining"?diff<0n?-diff:0n:diff>0n?diff:0n;
 if(value>limit)return {...declared,...empty,status:"blocked" as const,reason:"out-of-range-result" as const};
 return {...declared,status:"value-review" as const,reason:null,value:fixed(value),
   relation:diff<0n?"below-target" as const:diff>0n?"above-target" as const:"at-target" as const};
}

/** Pure route metadata: declaration and reports remain separate. */
export function recognizeGoalProgressOperation(question:string){
 const match=recognize(question);
 return match?{id:operations[match].id}:null;
}
