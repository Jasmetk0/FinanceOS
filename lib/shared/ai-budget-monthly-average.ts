import {validLocalQuestion} from "./local-analysis.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";
import {buildStructuredAnswerPreview} from "./ai-structured-answer.ts";

const operations={
 "expenses":{id:"budget-average-expenses",source:"budget-expenses",metric:"Výdaje",label:"Průměrné měsíční čisté výdaje"},
 "gross":{id:"budget-average-gross",source:"budget-gross",metric:"Celkové příjmy",label:"Průměrné měsíční celkové příjmy"},
 "net":{id:"budget-average-net",source:"budget-net",metric:"Čisté cash flow",label:"Průměrné měsíční čisté cash flow"}
} as const;
type Operation=keyof typeof operations;
const route={summary:"intent-routing-v1",evidenceIds:["budget"]};
const caveats=[
 "Průměr vychází pouze z evidovaných osobních CZK toků v přesně uvedených měsících.",
 "Shoda měsíčních souhrnů neprokazuje úplnost transakcí. Výpočet vychází ze zobrazené přesnosti souhrnu a není prognózou."
];

/** Exact integer arithmetic over the canonical CZK source precision.
 * Round once to haléře, ties away from zero. Never coerce to float. */
function averageCzk(value:string,count:number){
 if(!/^-?\d{1,15}(?:\.\d{1,2})?$/.test(value)||!Number.isInteger(count)||count<1||count>3)throw Error("Invalid monthly average operands");
 const negative=value.startsWith("-");
 const [whole,fraction=""]=value.replace(/^-/,"").split(".");
 const cents=BigInt(whole)*100n+BigInt(fraction.padEnd(2,"0"));
 const divisor=BigInt(count);
 const rounded=cents/divisor+(2n*(cents%divisor)>=divisor?1n:0n);
 return (negative&&rounded!==0n?"-":"")+String(rounded/100n)+"."+String(rounded%100n).padStart(2,"0");
}

function recognize(question:string):{operation:Operation;periodText:string}|null{
 const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/ +/g," ");
 // Entire question must match; never strip arbitrary constraints or
 // silently assume a period. Only explicit closed-month requests enter.
 const m=/^prumerne mesicni (ciste vydaje|vydaje|celkove prijmy|ciste cash flow) (za posledni [1-3] uzavrene mesice|za poslednich [1-3] uzavrenych mesicu|od \d{4}-\d{2} do \d{4}-\d{2})[?.]?$/u.exec(q);
 if(!m){
   const period=String.raw`(za posledni [1-3] uzavrene mesice|za poslednich [1-3] uzavrenych mesicu|od \d{4}-\d{2} do \d{4}-\d{2})[?.]?import {validLocalQuestion} from "./local-analysis.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";
import {buildStructuredAnswerPreview} from "./ai-structured-answer.ts";

const operations={
 "expenses":{id:"budget-average-expenses",source:"budget-expenses",metric:"Výdaje",label:"Průměrné měsíční čisté výdaje"},
 "gross":{id:"budget-average-gross",source:"budget-gross",metric:"Celkové příjmy",label:"Průměrné měsíční celkové příjmy"},
 "net":{id:"budget-average-net",source:"budget-net",metric:"Čisté cash flow",label:"Průměrné měsíční čisté cash flow"}
} as const;
type Operation=keyof typeof operations;
const route={summary:"intent-routing-v1",evidenceIds:["budget"]};
const caveats=[
 "Průměr vychází pouze z evidovaných osobních CZK toků v přesně uvedených měsících.",
 "Shoda měsíčních souhrnů neprokazuje úplnost transakcí. Výpočet vychází ze zobrazené přesnosti souhrnu a není prognózou."
];

/** Exact integer arithmetic over the canonical CZK source precision.
 * Round once to haléře, ties away from zero. Never coerce to float. */
function averageCzk(value:string,count:number){
 if(!/^-?\d{1,15}(?:\.\d{1,2})?$/.test(value)||!Number.isInteger(count)||count<1||count>3)throw Error("Invalid monthly average operands");
 const negative=value.startsWith("-");
 const [whole,fraction=""]=value.replace(/^-/,"").split(".");
 const cents=BigInt(whole)*100n+BigInt(fraction.padEnd(2,"0"));
 const divisor=BigInt(count);
 const rounded=cents/divisor+(2n*(cents%divisor)>=divisor?1n:0n);
 return (negative&&rounded!==0n?"-":"")+String(rounded/100n)+"."+String(rounded%100n).padStart(2,"0");
}

function recognize(question:string):{operation:Operation;periodText:string}|null{
 const q=question.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/ +/g," ");
 // Entire question must match; never strip arbitrary constraints or
 // silently assume a period. Only explicit closed-month requests enter.
 const m=/^prumerne mesicni (ciste vydaje|vydaje|celkove prijmy|ciste cash flow) (za posledni [1-3] uzavrene mesice|za poslednich [1-3] uzavrenych mesicu|od \d{4}-\d{2} do \d{4}-\d{2})[?.]?$/u.exec(q);
;
   const forms:readonly [Operation,string][]=[
     ["expenses",String.raw`^kolik jsem v prumeru mesicne (?:utratil|utratila|vydal|vydala) `],
     ["gross",String.raw`^jak[ay] byl prumer celkovych prijmu za mesic `],
     ["net",String.raw`^kolik korun mesicne v prumeru (?:zbyvalo|zbylo) z cisteho cash flow `]
   ];
   for(const [operation,prefix] of forms){
     const match=new RegExp(prefix+period,"u").exec(q);
     if(match)return {operation,periodText:match[1]};
   }
   return null;
 }
 return {operation:m[1]==="celkove prijmy"?"gross":m[1]==="ciste cash flow"?"net":"expenses",periodText:m[2]};
}

/** Isolated derived preview, not an override of the existing structured
 * engine. Caller supplies a canonical budget report; no data fetching,
 * model invocation, account writes or automatic route selection. */
export function buildBudgetMonthlyAveragePreview(question:unknown,referenceDate:string,rawReport:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid monthly average question");
 // Validate reference date even when the question is unsupported.
 inspectQuestionPeriod(question,referenceDate);
 const recognized=recognize(question);
 const base={schema:"financeos-budget-monthly-average-v1" as const,question,
   caveats:[...caveats],rounding:"half-away-from-zero-to-haler" as const,
   sourceAuthenticityVerified:false as const,completeCoverageVerified:false as const,
   semanticVerified:false as const,executionAuthorized:false as const,
   requiresUserConfirmation:true as const,modelUsed:false as const,financialDataFetched:false as const};
 if(!recognized)return {...base,status:"clarify" as const,reason:"unsupported-or-unspecified-request" as const,metric:null,months:[] as string[],value:null};
 const op=operations[recognized.operation];
 const metric={id:op.id,sourceMetricId:op.source,label:op.label,unit:"CZK/month" as const,origin:"calculated" as const,formula:"canonical-total / recorded-closed-month-count" as const};
 const period=inspectQuestionPeriod(recognized.periodText,referenceDate);
 if(period.status!=="recognized"||!period.range)return {...base,status:"clarify" as const,reason:"unresolved-period" as const,metric,months:[] as string[],value:null};
 // Rebuild a canonical source request with the identical explicit period.
 // Existing evidence validation owns coverage, availability and scope.
 const source=buildStructuredAnswerPreview(op.metric+" "+recognized.periodText,referenceDate,route,rawReport);
 const months=source.assessment.period.recordedMonths;
 const row=source.rows.find(r=>r.id===op.source);
 if(source.status!=="values-review"||source.returnedValueCount!==1||source.rows.length!==1||
    source.assessment.period.state!=="exact-recorded-months"||!row||row.unit!=="CZK"||row.value===null||
    row.state!=="recorded-value"||row.findingStatus!=="observed"||months.length<1||months.length>3)
   return {...base,status:"blocked" as const,reason:"source-not-verified-for-calculation" as const,metric,months:[] as string[],value:null};
 return {...base,status:"value-review" as const,reason:null,metric,months:[...months],value:averageCzk(row.value,months.length)};
}

/** Pure route metadata: no report access or calculation. */
export function recognizeBudgetAverageOperation(question:string){
 const match=recognize(question);
 return match?{id:operations[match.operation].id,periodText:match.periodText}:null;
}
