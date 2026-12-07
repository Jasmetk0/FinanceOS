import {parseFinancialComparisonLanguage} from "./ai-compositional-comparison-language.ts";
import {validLocalQuestion} from "./local-analysis.ts";
import {inspectQuestionPeriod,type MonthRange} from "./ai-question-parameters.ts";
import {inspectStructuredReadScope} from "./ai-structured-read-scope.ts";
import {normalizeFinancialLanguage,parseBudgetAverageLanguage,splitExplicitClosedMonthSuffix} from "./ai-compositional-budget-language.ts";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "./ai-unified-analysis.ts";

type Meaning=NonNullable<ReturnType<typeof planUnifiedAnalysis>["semantic"]>;
const metrics=[
 {id:"budget-gross",forms:["celkove prijmy","prijmy celkem"],label:"Celkové příjmy"},
 {id:"budget-income",forms:["bezne prijmy"],label:"Běžné příjmy"},
 {id:"budget-gifts",forms:["dary"],label:"Dary"},
 {id:"budget-interest",forms:["uroky"],label:"Úroky"},
 {id:"budget-cashback",forms:["cashback"],label:"Cashback"},
 {id:"budget-expenses",forms:["vydaje","ciste vydaje"],label:"Čisté výdaje"},
 {id:"budget-net",forms:["ciste cash flow"],label:"Čisté cash flow"},
 {id:"budget-savings",forms:["mira uspor"],label:"Míra úspor"}
] as const;
const averages=[
 {id:"budget-average-expenses",forms:["prumerne mesicni vydaje","prumerne mesicni ciste vydaje"],label:"Průměrné měsíční čisté výdaje"},
 {id:"budget-average-gross",forms:["prumerne mesicni celkove prijmy"],label:"Průměrné měsíční celkové příjmy"},
 {id:"budget-average-net",forms:["prumerne mesicni ciste cash flow"],label:"Průměrné měsíční čisté cash flow"}
] as const;
const followupSuffix=/^a (.+) (?:za stejne obdobi|za totez obdobi|za toto obdobi)[?.]?$/u;
const namedMonth=/^(.+?) za (?:leden|lednu|ledna|unor|unoru|brezen|breznu|brezna|duben|dubnu|dubna|kveten|kvetnu|kvetna|cerven|cervnu|cervna|cervenec|cervenci|cervence|srpen|srpnu|srpna|zari|rijen|rijnu|rijna|listopad|listopadu|prosinec|prosinci|prosince) \d{4}[?.]?$/u;
const isoMonth=/^(.+?) za \d{4}-\d{2}[?.]?$/u;
function allowedAnchor(question:string){
 if(parseBudgetAverageLanguage(question))return true;
 if(parseFinancialComparisonLanguage(question)?.pair==="budget")return true;
 const q=normalizeFinancialLanguage(question);
 const body=splitExplicitClosedMonthSuffix(q)?.body??namedMonth.exec(q)?.[1]??isoMonth.exec(q)?.[1];
 return !!body&&metrics.some(m=>m.forms.some(f=>f===body));
}
type Selection={id:string;label:string;orderedIds:string[]|null};
function select(phrase:string,previousQuestion:unknown):Selection|null{
 const found=[...metrics,...averages].filter(m=>m.forms.some(f=>f===phrase));
 if(found.length===1)return {...found[0],orderedIds:null};
 for(const [relative,kind] of [[false,"korunovy"],[true,"relativni"]] as const){
   for(const [reverse,pair] of [[false,"celkovych prijmu vuci cistym vydajum"],[true,"cistych vydaju vuci celkovym prijmum"]] as const){
     if(phrase===kind+" rozdil "+pair)return comparisonSelection(relative,reverse);
   }
   if(phrase===kind+" rozdil"&&validLocalQuestion(previousQuestion)){
     const prior=parseFinancialComparisonLanguage(previousQuestion);
     if(prior?.pair==="budget")return comparisonSelection(relative,prior.reverse);
   }
 }
 return null;
}
function comparisonSelection(relative:boolean,reverse:boolean):Selection{
 return {id:relative?"budget-relative-comparison":"budget-recorded-comparison",
   orderedIds:reverse?["budget-expenses","budget-gross"]:["budget-gross","budget-expenses"],
   label:relative?"Jaký je relativní rozdíl "+(reverse?"čistých výdajů vůči celkovým příjmům":"celkových příjmů vůči čistým výdajům"):
     "Jaký je rozdíl mezi "+(reverse?"čistými výdaji a celkovými příjmy":"celkovými příjmy a čistými výdaji")};
}
function monthIndex(month:string){return Number(month.slice(0,4))*12+Number(month.slice(5,7))-1;}
function monthString(i:number){return String(Math.floor(i/12)).padStart(4,"0")+"-"+String(i%12+1).padStart(2,"0");}
function supportedClosedRange(range:MonthRange,referenceDate:string){
 const count=monthIndex(range.until)-monthIndex(range.from);
 return count>=1&&count<=3&&range.until<=referenceDate.slice(0,7);
}
/** Context proposal only. The previous explicit question supplies an
 * absolute closed-month interval, never a financial value or permission.
 * Require explicit same-period wording; do not infer missing dates. */
export function planBudgetFollowup(question:unknown,referenceDate:string,previousQuestion:unknown,previousReferenceDate:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid budget followup question");
 inspectQuestionPeriod(question,referenceDate);
 const base={schema:"financeos-budget-followup-plan-v1" as const,question,referenceDate,
   financialDataRead:false as const,financialDataFetched:false as const,executionAuthorized:false as const,
   semanticVerified:false as const,contextAuthenticityVerified:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 const empty={previousQuestion:null,resolvedQuestion:null,metricId:null,period:null as MonthRange|null,semantic:null as Meaning|null,requiredReports:[] as string[],requiredConfirmations:[] as string[],requiredDeclarationFields:[] as string[]};
 const command=question.replace(/^a +/iu,"");
 if(inspectStructuredReadScope(question).status==="unsupported-action"||
    (command!==question&&validLocalQuestion(command)&&inspectStructuredReadScope(command).status==="unsupported-action"))
   return {...base,...empty,status:"unsupported" as const,reason:"explicit-action" as const};
 const match=followupSuffix.exec(normalizeFinancialLanguage(question));
 const selected=match?select(match[1],previousQuestion):null;
 if(!selected)return {...base,...empty,status:"clarify" as const,reason:"unsupported-followup" as const};
 if(!validLocalQuestion(previousQuestion)||previousReferenceDate!==referenceDate)
   return {...base,...empty,status:"clarify" as const,reason:"missing-or-stale-context" as const};
 const prior=planUnifiedAnalysis(previousQuestion,referenceDate);
 const temporal=prior.semantic?.period;
 if(!allowedAnchor(previousQuestion)||prior.status!=="review"||prior.requiredReports.length!==1||prior.requiredReports[0]!=="budget"||
    temporal?.kind!=="explicit-month-range"||!supportedClosedRange(temporal.range,referenceDate))
   return {...base,...empty,status:"clarify" as const,reason:"unresolved-budget-context" as const};
 const range={...temporal.range},metric=selected;
 const resolvedQuestion=metric.label+" od "+range.from+" do "+monthString(monthIndex(range.until)-1)+"?";
 const p=planUnifiedAnalysis(resolvedQuestion,referenceDate);
 if(p.status!=="review"||!p.semantic||p.requiredReports.length!==1||p.requiredReports[0]!=="budget"||
    p.semantic.requests.length!==1||p.semantic.requests[0].operation.id!==metric.id||
    (metric.orderedIds&&(p.semantic.requests[0].operands.length!==metric.orderedIds.length||p.semantic.requests[0].operands.some((o,i)=>o.metricId!==metric.orderedIds![i])))||
    p.semantic.period.kind!=="explicit-month-range"||p.semantic.period.range.from!==range.from||p.semantic.period.range.until!==range.until)
   return {...base,...empty,status:"clarify" as const,reason:"unresolved-rewrite" as const};
 return {...base,status:"review" as const,reason:null,previousQuestion,resolvedQuestion,metricId:metric.id,period:range,
   semantic:p.semantic,requiredReports:[...p.requiredReports],requiredConfirmations:["scope"],requiredDeclarationFields:["question","previousQuestion","referenceDate","scope","from","until"] as const};
}
function ownValue(object:unknown,key:string):unknown{
 if(!object||typeof object!=="object")return undefined;
 const d=Object.getOwnPropertyDescriptor(object,key);
 return d&&"value" in d?d.value:undefined;
}
/** Fresh declaration binds both questions, date, scope and exact inherited
 * interval before any report access, even for an otherwise confirmation-free
 * derived operation. Existing evidence checks decide exact coverage. */
export function buildBudgetFollowupPreview(question:unknown,referenceDate:string,previousQuestion:unknown,previousReferenceDate:unknown,reports:Partial<Record<"budget",unknown>>={},declaration:unknown=null){
 const plan=planBudgetFollowup(question,referenceDate,previousQuestion,previousReferenceDate);
 const base={schema:"financeos-budget-followup-preview-v1" as const,plan,executionAuthorized:false as const,
   financialDataFetched:false as const,sourceAuthenticityVerified:false as const,contextAuthenticityVerified:false as const,
   semanticVerified:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 if(plan.status!=="review"||!plan.resolvedQuestion||!plan.period)return {...base,status:plan.status,reason:plan.reason,result:null};
 if(ownValue(declaration,"question")!==question||ownValue(declaration,"previousQuestion")!==previousQuestion||
    ownValue(declaration,"referenceDate")!==referenceDate||ownValue(declaration,"scope")!=="budget"||
    ownValue(declaration,"from")!==plan.period.from||ownValue(declaration,"until")!==plan.period.until)
   return {...base,status:"blocked" as const,reason:"followup-declaration-unconfirmed",result:null};
 const preview=buildUnifiedAnalysisPreview(plan.resolvedQuestion,referenceDate,reports,{scope:"budget"});
 return {...base,status:preview.status,reason:preview.reason,result:preview.result};
}
