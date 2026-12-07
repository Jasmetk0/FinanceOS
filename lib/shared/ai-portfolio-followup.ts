import {validLocalQuestion} from "./local-analysis.ts";
import {inspectQuestionPeriod} from "./ai-question-parameters.ts";
import {inspectStructuredReadScope} from "./ai-structured-read-scope.ts";
import {normalizeFinancialLanguage} from "./ai-compositional-budget-language.ts";
import {parseFinancialComparisonLanguage} from "./ai-compositional-comparison-language.ts";
import {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "./ai-unified-analysis.ts";

type Meaning=NonNullable<ReturnType<typeof planUnifiedAnalysis>["semantic"]>;
const metrics=[
 {id:"portfolio-value",forms:["hodnota portfolia","evidovana hodnota portfolia"],rewrite:"Uveď evidovanou hodnotu portfolia."},
 {id:"portfolio-deposits",forms:["celkove vklady","hrube vklady"],rewrite:"Jaká je výše celkových vkladů?"},
 {id:"portfolio-withdrawals",forms:["vybery","celkove vybery"],rewrite:"Zobraz evidované výběry."},
 {id:"portfolio-net",forms:["ciste vklady"],rewrite:"Kolik činí čisté vklady?"},
 {id:"portfolio-rewards",forms:["externi odmeny"],rewrite:"Uveď externí odměny zvlášť."},
 {id:"portfolio-capital",forms:["kapital pro vypocet vykonnosti"],rewrite:"Jaký je kapitál pro výpočet výkonnosti?"},
 {id:"portfolio-profit",forms:["investicni zisk","investicni ztrata"],rewrite:"Uveď evidovaný investiční zisk."},
 {id:"portfolio-rate",forms:["jednoducha vynosnost"],rewrite:"Jaká je jednoduchá výnosnost?"}
] as const;
const bare=(q:string)=>normalizeFinancialLanguage(q).replace(/[?.]$/u,"");
function allowedAnchor(question:string){
 const comparison=parseFinancialComparisonLanguage(question);
 if(comparison)return comparison.pair==="portfolio";
 const body=bare(question);
 return metrics.some(m=>bare(m.rewrite)===body||m.forms.some(f=>f===body))||
   ["hodnota portfolia a ciste vklady","hodnota portfolia a investicni zisk","investicni zisk a jednoducha vynosnost","jaka je hodnota portfolia","kolik mam v portfoliu"].includes(body);
}
type Selection={id:string;rewrite:string;orderedIds:string[]|null};
function comparisonSelection(relative:boolean,reverse:boolean):Selection{
 const orderedIds=reverse?["portfolio-net","portfolio-value"]:["portfolio-value","portfolio-net"];
 return {id:relative?"portfolio-relative-comparison":"portfolio-recorded-comparison",orderedIds,
   rewrite:relative?
     "Jaký je relativní rozdíl "+(reverse?"čistých vkladů vůči hodnotě portfolia":"hodnoty portfolia vůči čistým vkladům")+"?":
     "Jaký je rozdíl mezi "+(reverse?"čistými vklady a hodnotou portfolia":"hodnotou portfolia a čistými vklady")+"?"};
}
function select(question:string,previousQuestion:string):Selection|null{
 const body=bare(question);
 if(!body.startsWith("a "))return null;
 const phrase=body.slice(2).replace(/ u tohoto portfolia$/u,"");
 const found=metrics.filter(m=>m.forms.some(f=>f===phrase));
 if(found.length===1)return {id:found[0].id,rewrite:found[0].rewrite,orderedIds:null};
 for(const [relative,kind] of [[false,"korunovy"],[true,"relativni"]] as const){
   for(const [reverse,pair] of [[false,"hodnoty portfolia vuci cistym vkladum"],[true,"cistych vkladu vuci hodnote portfolia"]] as const){
     if(phrase===kind+" rozdil "+pair)return comparisonSelection(relative,reverse);
   }
   // An omitted pair is safe to propose only after a fully recognized
   // comparison; neither a value nor a different metric implies a pair.
   if(phrase===kind+" rozdil"){
     const prior=parseFinancialComparisonLanguage(previousQuestion);
     if(prior?.pair==="portfolio")return comparisonSelection(relative,prior.reverse);
   }
 }
 return null;
}
/** Only explicit, same-reference-date portfolio anchors. No holdings,
 * broker subsets, historical periods, ownership or values are inherited. */
export function planPortfolioFollowup(question:unknown,referenceDate:string,previousQuestion:unknown,previousReferenceDate:unknown){
 if(!validLocalQuestion(question))throw Error("Invalid portfolio followup question");
 inspectQuestionPeriod(question,referenceDate);
 const base={schema:"financeos-portfolio-followup-plan-v1" as const,question,referenceDate,
   financialDataRead:false as const,financialDataFetched:false as const,executionAuthorized:false as const,
   semanticVerified:false as const,contextAuthenticityVerified:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 const empty={previousQuestion:null,resolvedQuestion:null,metricId:null,semantic:null as Meaning|null,requiredReports:[] as string[],requiredConfirmations:[] as string[],requiredDeclarationFields:[] as string[]};
 const command=question.replace(/^a +/iu,"");
 if(inspectStructuredReadScope(question).status==="unsupported-action"||
    (command!==question&&validLocalQuestion(command)&&inspectStructuredReadScope(command).status==="unsupported-action"))
   return {...base,...empty,status:"unsupported" as const,reason:"explicit-action" as const};
 if(!validLocalQuestion(previousQuestion)||previousReferenceDate!==referenceDate)
   return {...base,...empty,status:"clarify" as const,reason:"missing-or-stale-context" as const};
 const prior=planUnifiedAnalysis(previousQuestion,referenceDate);
 if(!allowedAnchor(previousQuestion)||prior.status!=="review"||prior.requiredReports.length!==1||prior.requiredReports[0]!=="portfolio"||
    prior.semantic?.period.kind!=="recorded-snapshot")
   return {...base,...empty,status:"clarify" as const,reason:"unresolved-portfolio-context" as const};
 const selected=select(question,previousQuestion);
 if(!selected)return {...base,...empty,status:"clarify" as const,reason:"unsupported-followup" as const};
 const p=planUnifiedAnalysis(selected.rewrite,referenceDate);
 if(p.status!=="review"||!p.semantic||p.requiredReports.length!==1||p.requiredReports[0]!=="portfolio"||
    p.semantic.period.kind!=="recorded-snapshot"||p.semantic.requests.length!==1||
    p.semantic.requests[0].operation.id!==selected.id||
    (selected.orderedIds&&(p.semantic.requests[0].operands.length!==selected.orderedIds.length||
     p.semantic.requests[0].operands.some((o,i)=>o.metricId!==selected.orderedIds![i]))))
   return {...base,...empty,status:"clarify" as const,reason:"unresolved-rewrite" as const};
 return {...base,status:"review" as const,reason:null,previousQuestion,resolvedQuestion:selected.rewrite,metricId:selected.id,
   semantic:p.semantic,requiredReports:[...p.requiredReports],requiredConfirmations:["scope"],
   requiredDeclarationFields:["question","previousQuestion","referenceDate","scope"] as const};
}
function ownValue(object:unknown,key:string):unknown{
 if(!object||typeof object!=="object")return undefined;
 const d=Object.getOwnPropertyDescriptor(object,key);
 return d&&"value" in d?d.value:undefined;
}
/** Fresh clause-bound scope declaration before any report access,
 * including comparisons. It is not verified ownership or authorization. */
export function buildPortfolioFollowupPreview(question:unknown,referenceDate:string,previousQuestion:unknown,previousReferenceDate:unknown,reports:Partial<Record<"portfolio",unknown>>={},declaration:unknown=null){
 const plan=planPortfolioFollowup(question,referenceDate,previousQuestion,previousReferenceDate);
 const base={schema:"financeos-portfolio-followup-preview-v1" as const,plan,executionAuthorized:false as const,
   financialDataFetched:false as const,sourceAuthenticityVerified:false as const,contextAuthenticityVerified:false as const,
   semanticVerified:false as const,modelUsed:false as const,requiresUserConfirmation:true as const};
 if(plan.status!=="review"||!plan.resolvedQuestion)return {...base,status:plan.status,reason:plan.reason,result:null};
 if(ownValue(declaration,"question")!==question||ownValue(declaration,"previousQuestion")!==previousQuestion||
    ownValue(declaration,"referenceDate")!==referenceDate||ownValue(declaration,"scope")!=="portfolio")
   return {...base,status:"blocked" as const,reason:"followup-declaration-unconfirmed" as const,result:null};
 const preview=buildUnifiedAnalysisPreview(plan.resolvedQuestion,referenceDate,reports,{scope:"portfolio"});
 return {...base,status:preview.status,reason:preview.reason,result:preview.result};
}
