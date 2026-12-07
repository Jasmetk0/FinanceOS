import {buildFinancialConversationPreview,type ConversationPreviewInput} from "./ai-financial-conversation.ts";
import {createFinancialConversationSession} from "./ai-financial-conversation-session.ts";
import type {planUnifiedAnalysis,buildUnifiedAnalysisPreview} from "./ai-unified-analysis.ts";

type Meaning=NonNullable<ReturnType<typeof planUnifiedAnalysis>["semantic"]>;
type Result=NonNullable<ReturnType<typeof buildUnifiedAnalysisPreview>["result"]>;
type Row={metricId:string;label:string;unit:string;value:string|null;display:string|null;state:"recorded-value"|"calculated-value"|"unavailable"|"unknown"|"withheld";attention:boolean};
type Section={rows:Row[];months:string[];ticker:string|null;caveats:string[]};
const labels:Readonly<Record<string,string>>={
 "budget-gross":"Celkové příjmy včetně darů, úroků a cashbacku","budget-income":"Běžné příjmy","budget-gifts":"Dary","budget-interest":"Úroky","budget-cashback":"Cashback","budget-expenses":"Čisté výdaje po refundacích","budget-net":"Čisté cash flow","budget-savings":"Míra úspor",
 "portfolio-value":"Evidovaná hodnota portfolia","portfolio-deposits":"Celkové vklady","portfolio-withdrawals":"Celkové výběry","portfolio-net":"Čisté vklady","portfolio-rewards":"Externí odměny","portfolio-capital":"Kapitál pro výpočet výkonnosti","portfolio-profit":"Odhad investičního zisku/ztráty","portfolio-rate":"Jednoduchá výnosnost",
 "position-value":"Evidovaná hodnota pozice","position-quantity":"Evidované množství","position-pnl":"Nerealizovaný výsledek pozice","goal-income":"Deklarovaný měsíční příjem v dnešních Kč","goal-rate":"Deklarovaná roční míra výběru","goal-capital":"Aritmeticky potřebný kapitál v dnešních Kč",
 "budget-average-expenses":"Průměrné měsíční čisté výdaje","budget-average-gross":"Průměrné měsíční celkové příjmy","budget-average-net":"Průměrné měsíční čisté cash flow","position-value-per-unit":"Evidovaná hodnota na jednotku","goal-capital-progress":"Kapitálové pokrytí cíle","goal-capital-remaining":"Zbývající kapitál do cíle","goal-capital-surplus":"Kapitál nad cílem"
};
const units:Readonly<Record<string,string>>={"CZK":"Kč","percent":"%","quantity":"ks","CZK/month":"Kč/měsíc","CZK/unit":"Kč/jednotku"};
function labelFor(id:string){
 if(!Object.hasOwn(labels,id))throw Error("Unknown answer metric");
 return labels[id];
}
// Keep source precision exactly, including trailing zeros. No conversion
// through Number, rounding, percentage scaling or financial arithmetic.
function displayValue(value:string,unit:string){
 if(!Object.hasOwn(units,unit)||!/^-?\d{1,15}(?:\.\d{1,12})?$/u.test(value))throw Error("Invalid answer quantity");
 const negative=value.startsWith("-");
 const [whole,fraction]=value.replace(/^-/u,"").split(".");
 return (negative?"−":"")+whole.replace(/\B(?=(\d{3})+(?!\d))/gu,"\u00a0")+(fraction===undefined?"":","+fraction)+"\u00a0"+units[unit];
}
function comparisonLabel(request:Meaning["requests"][number]){
 const [first,second]=request.operands;
 if(request.operands.length!==2)throw Error("Invalid comparison operands");
 return (request.operation.family==="relative-comparison"?"Relativní rozdíl":"Korunový rozdíl")+": "+labelFor(first.metricId)+" − "+labelFor(second.metricId)+(request.operation.family==="relative-comparison"?" (základna: "+labelFor(second.metricId)+")":"");
}
function section(result:Result,meaning:Meaning):Section{
 if(result.schema==="financeos-structured-answer-preview-v1"){
   if(result.rows.length!==meaning.requests.length)throw Error("Invalid answer row count");
   const rows:Row[]=result.rows.map((r,i)=>{
     const request=meaning.requests[i];
     if(request.operation.id!==r.id||request.resultUnit!==r.unit)throw Error("Inconsistent answer row");
     if((r.state==="recorded-value")!==(r.value!==null))throw Error("Inconsistent answer value state");
     return {metricId:r.id,label:labelFor(r.id),unit:r.unit,value:r.value,
       display:r.value===null?null:displayValue(r.value,r.unit),state:r.state,attention:r.findingStatus==="attention"};
   });
   if(rows.filter(r=>r.value!==null).length!==result.returnedValueCount)throw Error("Inconsistent answer value count");
   return {rows,months:[...result.assessment.period.recordedMonths],
     ticker:result.assessment.tickerState==="matched"?meaning.identity.mentionedTicker:null,caveats:[...result.caveats]};
 }
 if(result.status!=="value-review"||!result.metric||meaning.requests.length!==1)throw Error("Invalid derived answer");
 const request=meaning.requests[0],metric=result.metric;
 if(metric.id!==request.operation.id||metric.unit!==request.resultUnit)throw Error("Inconsistent derived answer");
 const comparison=request.operation.family==="absolute-comparison"||request.operation.family==="relative-comparison";
 const value="signedDifference" in result?result.signedDifference:"relativeDifferencePct" in result?result.relativeDifferencePct:result.value;
 if(value===null)throw Error("Missing derived answer value");
 return {rows:[{metricId:metric.id,label:comparison?comparisonLabel(request):labelFor(metric.id),unit:metric.unit,value,
   display:displayValue(value,metric.unit),state:"calculated-value",attention:false}],
   months:"months" in result?[...result.months]:[],ticker:"ticker" in result?result.ticker:null,caveats:[...result.caveats]};
}
function statusText(status:string,reason:string|null){
 if(status==="unsupported")return "Tento požadavek nepodporuji. Mohu pouze zobrazovat a počítat finanční údaje z dodaných podkladů.";
 if(status==="clarify")return reason==="missing-or-stale-context"?"Upřesni prosím předchozí kontext. Bez něj nemohu určit požadovaný údaj.":"Upřesni prosím požadovaný údaj, období nebo kontext. Nechci vybrat jinou metriku.";
 if(status==="blocked")return "Výsledek nemohu bezpečně zobrazit. Ověř potřebná potvrzení a finanční podklady.";
 if(status==="no-values")return "Požadované údaje nejsou doložené. Chybějící údaj neznamená nulu.";
 if(status==="partial-review")return "Některé požadované údaje nejsou doložené. Zobrazuji pouze dostupné hodnoty.";
 return "Výsledky z dodaných finančních podkladů:";
}
function renderSection(s:Section){
 const lines:string[]=[];
 if(s.months.length)lines.push("Evidované měsíce: "+s.months.join(", ")+".");
 if(s.ticker)lines.push("Ticker: "+s.ticker+".");
 for(const r of s.rows)lines.push(r.label+": "+(r.display??(r.state==="unavailable"?"nedostupný údaj":r.state==="unknown"?"nedoložená dostupnost":"hodnota nezobrazena"))+"."+(r.attention&&r.value!==null?" Zdroj obsahuje výhrady.":""));
 return lines.join("\n");
}
/** Build and immediately render a fresh preview. Do not accept an
 * externally supplied result, model completion or cached numeric claim.
 * Fixed Czech labels and exact decimal strings are the only value text.
 * Raw question text is never interpolated into the answer. */
export function buildFinancialConversationAnswer(question:unknown,referenceDate:string,context:unknown=null,input:ConversationPreviewInput|null=null){
 return renderFreshPreview(buildFinancialConversationPreview(question,referenceDate,context,input));
}
// Private renderer: only reached with a preview produced synchronously
// by this module or the session engine. No caller-supplied result API.
function renderFreshPreview(p:ReturnType<typeof buildFinancialConversationPreview>){
 const sections:Section[]=[];
 if(p.status==="values-review"||p.status==="value-review"||p.status==="partial-review"||p.status==="no-values"){
   if(p.plan.mode==="batch"){
     if(!p.preview||!("results" in p.preview)||!p.plan.batch||p.preview.results.length!==p.plan.batch.items.length)
       throw Error("Inconsistent batch answer");
     for(const [i,item] of p.plan.batch.items.entries()){
       const entry=p.preview.results[i];
       if(entry.index!==item.index||entry.question!==item.question)throw Error("Inconsistent batch answer order");
       sections.push(section(entry.result,item.semantic));
     }
   }else{
     const meaning=p.plan.mode==="single"?p.plan.single?.semantic:p.plan.followup?.semantic;
     if(!meaning||!p.preview||!("result" in p.preview)||!p.preview.result)throw Error("Missing answer result");
     sections.push(section(p.preview.result,meaning));
   }
 }
 const caveats=[...new Set(sections.flatMap(s=>s.caveats))];
 const text=[statusText(p.status,p.reason),...sections.map((s,i)=>(sections.length>1?"Požadavek "+(i+1)+"\n":"")+renderSection(s)),
   ...(caveats.length?["Omezení: "+caveats.join(" ")]:[])].join("\n\n");
 return {schema:"financeos-financial-conversation-answer-v1" as const,status:p.status,reason:p.reason,text,sections,caveats,
   returnedValueCount:sections.flatMap(s=>s.rows).filter(r=>r.value!==null).length,
   modelUsed:false as const,executionAuthorized:false as const,financialDataFetched:false as const,
   semanticVerified:false as const,sourceAuthenticityVerified:false as const,completeCoverageVerified:false as const,
   requiresUserConfirmation:true as const};
}

/** One complete conversational turn: one engine evaluation, one rendering.
 * The underlying session owns its lexical anchor and revision. No answer,
 * financial report, or confirmation is retained by this adapter. On a
 * rendering exception, invalidate the newly installed anchor before
 * propagating the error. A revision conflict has no answer to publish. */
export function createFinancialAnswerSession(){
 const session=createFinancialConversationSession();
 function submit(question:unknown,referenceDate:string,expectedRevision:unknown,input:ConversationPreviewInput|null=null){
   const turn=session.submit(question,referenceDate,expectedRevision,input);
   const base={schema:"financeos-financial-answer-session-turn-v1" as const,status:turn.status,reason:turn.reason,
     state:turn.state,executionAuthorized:false as const,financialDataFetched:false as const,
     modelUsed:false as const,contextAuthenticityVerified:false as const};
   if(!turn.preview)return {...base,answer:null};
   try{
     const answer=renderFreshPreview(turn.preview);
     return {...base,answer};
   }catch(error){
     session.reset();
     throw error;
   }
 }
 return Object.freeze({snapshot:session.snapshot,plan:session.plan,reset:session.reset,submit});
}
