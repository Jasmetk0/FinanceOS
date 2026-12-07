import {inspectPositionQuestionIdentity} from "./ai-position-question-identity.ts";
import {buildStructuredQuery} from "./ai-structured-query.ts";
import {assessStructuredQueryEvidence} from "./ai-query-evidence.ts";
import {buildFinancialKnowledge,type FinancialKnowledgeFact} from "./ai-metric-grounding.ts";
import {parseLocalAnalysis} from "./local-analysis.ts";

const caveats={
 budget:["Pouze evidované osobní CZK toky, nikoli úplný osobní rozpočet.","Shoda evidovaných měsíců neprokazuje úplnost transakcí; poslední měsíc může být neúplný."],
 portfolio:["Evidované investiční účty, nikoli celé čisté jmění.","Investiční výsledek není anualizovaná výnosnost, XIRR, realizovaný zisk ani daňový základ."],
 position:["Evidované řádky potvrzeného tickeru; ocenění nemusí být aktuální.","Nerealizovaný výsledek není realizovaný zisk ani úplná výnosnost."],
 goal:["Deklarované nastavení a aritmetický výpočet v dnešních Kč, nikoli skutečný stav investic.","Nejde o zaručený příjem, doporučenou sazbu výběru ani potvrzení dosažitelnosti cíle."]
} as const;
type MetricRow={id:string;label:string;findingId:string;unit:FinancialKnowledgeFact["unit"];
 availability:"available"|"unavailable"|"unknown";origin:FinancialKnowledgeFact["origin"]|null;
 findingStatus:FinancialKnowledgeFact["findingStatus"];value:string|null;
 state:"recorded-value"|"unavailable"|"unknown"|"withheld";explanation:string};
const unavailableMessage=(id:string)=>id==="portfolio-profit"||id==="portfolio-rate"?"Výsledek není doložen použitelným a konzistentním souhrnem; neznamená to nulový výnos.":
 id==="goal-capital"?"Potřebný kapitál nelze z doloženého nastavení bezpečně určit.":
 "Požadovaná hodnota není doložena; chybějící údaj není nula.";

/** Preview only. Caller supplies an existing report; no data fetch or
 * model call. No values are returned for unresolved scope, constraints,
 * units, dates or ticker. Partial responses only for missing metric values.
 * Schema checks are not authentication and no execution is authorized. */
export function buildStructuredAnswerPreview(question:unknown,referenceDate:string,route:unknown,rawReport:unknown,confirmedTicker:unknown=null){
 const plan=buildStructuredQuery(question,referenceDate,route);
 const topic=plan.routing.topic;
 const supported=plan.readScope.status!=="unsupported-action"&&topic!==null&&Object.hasOwn(caveats,topic);
 // Freeze a plain snapshot of supplied data; ignore any report entirely
 // on abstention/unsupported scope. Revalidate it before projection.
 const identity=supported&&topic==="position"?inspectPositionQuestionIdentity(question,confirmedTicker):null;
 const conflict=identity?.status==="mismatch"||identity?.status==="multiple";
 const snapshot=supported&&!conflict&&rawReport!=null?structuredClone(rawReport):null;
 const assessment=assessStructuredQueryEvidence(question,referenceDate,route,snapshot,confirmedTicker);
 const onlyMetricBlockers=assessment.blockers.every(b=>b==="metric-unavailable"||b==="metric-unknown");
 const mayReturnValues=assessment.plan.status==="review"&&assessment.planBlockers.length===0&&onlyMetricBlockers&&assessment.reportInspected&&assessment.sourceSchema!==null;
 const facts=mayReturnValues&&assessment.sourceSchema?buildFinancialKnowledge(parseLocalAnalysis(snapshot,assessment.sourceSchema).findings).facts:[];
 const rows:MetricRow[]=assessment.metrics.map(m=>{
   const base={id:m.id,label:m.label,findingId:m.findingId,unit:m.unit,availability:m.availability,origin:m.origin,findingStatus:m.findingStatus};
   if(!mayReturnValues)return {...base,value:null,state:"withheld",explanation:"Nejdřív vyřeš omezení dotazu a podkladů."};
   if(m.availability==="unavailable")return {...base,value:null,state:"unavailable",explanation:unavailableMessage(m.id)};
   if(m.availability==="unknown")return {...base,value:null,state:"unknown",explanation:"Dostupnost nelze určit z kanonického podkladu."};
   const fact=facts.find(f=>f.id===m.id&&f.findingId===m.findingId&&f.unit===m.unit);
   if(!fact||fact.availability!=="available"||fact.value===null||fact.findingStatus!==m.findingStatus||fact.origin!==m.origin)throw Error("Inconsistent financial evidence projection");
   return {...base,value:fact.value,state:"recorded-value",explanation:m.findingStatus==="attention"?"Zdroj obsahuje výhrady; hodnota může být neúplná nebo neaktuální.":"Hodnota převzatá z evidovaného souhrnu v jeho původní přesnosti."};
 });
 const returned=rows.filter(r=>r.state==="recorded-value").length;
 const status=assessment.status==="unsupported"?"unsupported" as const:assessment.status==="clarify"?"clarify" as const:
   !mayReturnValues?"blocked" as const:returned===0?"no-values" as const:returned===rows.length?"values-review" as const:"partial-review" as const;
 // Do not return entire findings: they can contain excluded metric values.
 // Preserve scope caveats and per-metric source status/identity instead.
 return {schema:"financeos-structured-answer-preview-v1" as const,status,assessment,rows,
   caveats:supported?[...caveats[topic as keyof typeof caveats]]:[],
   returnedValueCount:returned,modelUsed:false as const,sourceAuthenticityVerified:false as const,
   completeCoverageVerified:false as const,semanticVerified:false as const,
   requiresUserConfirmation:true as const,executionAuthorized:false as const,partial:true as const};
}
