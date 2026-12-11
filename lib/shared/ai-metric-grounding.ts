import type {LocalFinding} from "./local-analysis.ts";
import {canonicalFinancialDecimal,canonicalFinancialSuffixQuantity,financialSuffixQuantityPattern} from "./ai-numeric-grounding.ts";

type Metric={id:string;finding:string;source:string;aliases:readonly string[]};
type Scope={findings:readonly string[];metrics:readonly Metric[]};
const metric=(id:string,finding:string,source:string,aliases:readonly string[]):Metric=>({id,finding,source,aliases});
const literal=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
const fixed=(id:string,finding:string,label:string,aliases:readonly string[])=>metric(id,finding,literal(label),[label,...aliases]);

// Sources are the explicit canonical labels emitted by the existing deterministic
// projectors, not text from the user's question or untrusted conversation.
const scopes:readonly Scope[]=[
 {findings:["budget-totals","cashflow"],metrics:[
  fixed("budget-gross","budget-totals","Příjmy celkem včetně darů, úroků a cashbacku",["příjmy celkem","celkové příjmy"]),
  fixed("budget-income","budget-totals","Příjmy",["běžné příjmy"]),
  fixed("budget-gifts","budget-totals","Dary",[]),
  fixed("budget-interest","budget-totals","Úroky",[]),
  fixed("budget-cashback","budget-totals","Cashback",[]),
  fixed("budget-expenses","budget-totals","Evidované čisté výdaje po refundacích",["čisté výdaje","evidované výdaje","výdaje"]),
  fixed("budget-net","budget-totals","Čisté cash flow",["čistý peněžní tok"]),
  fixed("budget-savings","budget-totals","Míra úspor",[]),
 ]},
 {findings:["portfolio-capital","portfolio-return"],metrics:[
  metric("portfolio-value","portfolio-capital",String.raw`Evidovaná hodnota \d+ investičních účtů \(brokerage, crypto, P2P\)`,["hodnota portfolia","evidovaná hodnota portfolia","hodnota investičních účtů","evidovaná hodnota investičních účtů"]),
  fixed("portfolio-deposits","portfolio-capital","Vklady",["celkové vklady"]),
  fixed("portfolio-withdrawals","portfolio-capital","Výběry",["celkové výběry"]),
  fixed("portfolio-net","portfolio-capital","Čisté vklady",[]),
  fixed("portfolio-rewards","portfolio-capital","Externí odměny",[]),
  fixed("portfolio-capital","portfolio-capital","Kapitál pro výpočet výkonnosti",[]),
  fixed("portfolio-profit","portfolio-return","Odhad investičního zisku/ztráty",["odhad investičního zisku","odhad investiční ztráty","investiční zisk/ztráta","investiční zisk","investiční ztráta","odhad zisku"]),
  fixed("portfolio-rate","portfolio-return","Jednoduchá výnosnost",[]),
 ]},
 {findings:["position-overview","position-pnl"],metrics:[
  fixed("position-value","position-overview","Evidovaná hodnota",["hodnota pozice","evidovaná hodnota pozice","současná hodnota pozice","celková hodnota pozice"]),
  fixed("position-pnl","position-pnl","Součet známého nerealizovaného výsledku",["nerealizovaný výsledek","nerealizovaný zisk/ztráta"]),
 ]},
 {findings:["goal-horizon","goal-capital"],metrics:[
  fixed("goal-income","goal-capital","Deklarovaný měsíční cíl v dnešních Kč",["deklarovaný měsíční cíl","měsíční cíl","cílový měsíční příjem"]),
  fixed("goal-rate","goal-capital","Deklarovaná roční míra výběru",["roční míra výběru"]),
  fixed("goal-capital","goal-capital","Aritmeticky potřebný kapitál v dnešních Kč",["aritmeticky potřebný kapitál","potřebný kapitál","cílový kapitál"]),
 ]},
];
// Guard-only bindings for the overview report. Keep the routing/knowledge
// catalog unchanged. These unambiguous claims also fail when the approved
// snapshot has no concentration finding; another finding cannot lend its value.
const concentrationBindings:readonly Metric[]=[
 fixed("concentration-largest","concentration","Největší kladná pozice",["největší pozice"]),
 fixed("concentration-top-three","concentration","Tři největší",["tři největší pozice","tři největší kladné pozice"]),
];
// Simple overview cashflow uses different source grammar than budget report.
// Do not apply budget label rules to that unrelated finding.
const activeMetrics=(evidence:readonly LocalFinding[])=>scopes.filter(s=>s.findings.some(id=>id!=="cashflow"&&evidence.some(f=>f.id===id))).flatMap(s=>s.metrics);
const normalized=(s:string)=>s.normalize("NFC").replace(/\u2212/g,"-");
const q=financialSuffixQuantityPattern;
function sourceValue(rule:Metric,evidence:readonly LocalFinding[]){
 const rows=evidence.filter(f=>f.id===rule.finding&&f.status!=="unavailable");
 if(rows.length!==1)return null;
 const pattern=new RegExp(String.raw`(?:^|[.!?,]\s+)(?:${rule.source}):\s*(${q})(?=\s*(?:[.,;!?]|$))`,"giu");
 const matches=[...normalized(rows[0].detail).matchAll(pattern)];
 return matches.length===1?canonicalFinancialSuffixQuantity(matches[0][1]):null;
}
/** Bind a finite set of explicit metric-before-quantity statements to the
 * corresponding canonical finding/label. This is deliberately not general
 * natural-language reasoning, an entailment model or a completeness check. */
export function inspectFinancialMetricGrounding(summary:string,evidence:readonly LocalFinding[]){
 const rules=[...activeMetrics(evidence),...concentrationBindings];
 const aliases=new Map<string,Metric>();
 for(const rule of rules)for(const label of rule.aliases)aliases.set(label.toLowerCase(),rule);
 const labels=[...aliases.keys()].sort((a,b)=>b.length-a.length).map(literal);
 const checked:{metric:string;reason:"missing-source"|"different-value"|null}[]=[];
 if(labels.length){
   // Longest aliases first, so "čisté vklady" cannot be read as "vklady".
   // Only explicit suffix amounts / percentages and fixed connectors.
   const pattern=new RegExp(String.raw`(?<![\p{L}\d_])(${labels.join("|")})(?![\p{L}\d_])\s*(?::\s*|(?:je|jsou|činí|dosahuje|dosahují|byl|byla|bylo|byly|představuje|tvoří)\s+)?(${q})`,"giu");
   for(const m of normalized(summary).matchAll(pattern)){
     const rule=aliases.get(m[1].toLowerCase())!;
     const source=sourceValue(rule,evidence),claim=canonicalFinancialSuffixQuantity(m[2]);
     checked.push({metric:rule.id,reason:source===null?"missing-source":source!==claim?"different-value":null});
   }
 }
 const rejected=checked.filter(r=>r.reason!==null);
 return {schema:"financeos-financial-metric-grounding-v1" as const,passed:rejected.length===0,
         checkedCount:checked.length,rejectedCount:rejected.length,rejected,semanticVerified:false as const};
}

type Availability="available"|"unavailable"|"unknown";
// Explicit canonical negative states for fields in otherwise usable findings.
// Missing a parseable value alone is not evidence that a metric is unavailable.
const missingState:Readonly<Record<string,RegExp>>={
 "budget-savings":/(?:^|\. )Míra úspor není doložena \(bez kladného souhrnu příjmů\)\./,
 "portfolio-rate":/(?:^|\. )Jednoduchá výnosnost není doložena\./,
 "position-value":/(?:^|\. )Evidovaná hodnota: nedoložena\./,
 "goal-income":/(?:^|\. )Deklarovaný měsíční cíl v dnešních Kč: nenastaven\./,
 "goal-rate":/(?:^|\. )Deklarovaná roční míra výběru: nenastavena\./,
 "goal-capital":/(?:^|\. )Potřebný kapitál nelze bezpečně určit\./,
};
function availability(rule:Metric,evidence:readonly LocalFinding[]):Availability{
 const rows=evidence.filter(f=>f.id===rule.finding);
 if(rows.length!==1)return "unknown";
 if(rows[0].status==="unavailable")return "unavailable";
 if(sourceValue(rule,evidence)!==null)return "available";
 return missingState[rule.id]?.test(rows[0].detail)?"unavailable":"unknown";
}
function positionQuantity(evidence:readonly LocalFinding[]):{state:Availability;value:string|null}{
 const rows=evidence.filter(f=>f.id==="position-overview");
 if(rows.length!==1)return {state:"unknown",value:null};
 const row=rows[0];
 if(row.status==="unavailable")return {state:"unavailable",value:null};
 const matches=[...row.detail.matchAll(/(?:^|\. )Evidované množství: ([^.!?]+)(?=\. |\.$)/g)];
 if(matches.length!==1)return {state:"unknown",value:null};
 if(matches[0][1]==="nedoloženo")return {state:"unavailable",value:null};
 const raw=matches[0][1].replace(/\u2212/g,"-");
 if(!/^[+-]?(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:,\d+)?$/.test(raw))return {state:"unknown",value:null};
 const canonical=canonicalFinancialDecimal(raw);
 return canonical===null?{state:"unknown",value:null}:{state:"available",value:canonical};
}
function positionQuantityAvailability(evidence:readonly LocalFinding[]):Availability{
 return positionQuantity(evidence).state;
}
/** Narrow assertion grammar for entire explicit availability sentences.
 * Do not interpret questions, hedges, quotations, implied availability,
 * or a missing canonical label as proof of absence. */
export function inspectFinancialAvailabilityGrounding(summary:string,evidence:readonly LocalFinding[]){
 const aliases=new Map<string,{metric:string;state:Availability}>();
 for(const rule of activeMetrics(evidence)){
   const state=availability(rule,evidence);
   for(const label of rule.aliases)aliases.set(label.toLowerCase(),{metric:rule.id,state});
 }
 if(evidence.some(f=>f.id==="position-overview")){
   for(const label of ["počet kusů","evidované množství","množství pozice"])aliases.set(label,{metric:"position-quantity",state:positionQuantityAvailability(evidence)});
 }
 const labels=[...aliases.keys()].sort((a,b)=>b.length-a.length).map(literal);
 const checked:{metric:string;claimed:"available"|"unavailable";source:Availability;contradiction:boolean}[]=[];
 if(labels.length){
   // A negative copula and a negative participle must not be interpreted
   // as a double negative. Require a whole supported assertion instead.
   const positive=String.raw`(?:je|jsou)\s+(?:doložen[aoiy]?|znám[aoiy]?)`;
   const negative=String.raw`(?:(?:není|nejsou)\s+(?:doložen[aoiy]?|znám[aoiy]?)|(?:je|jsou)\s+(?:nedoložen[aoiy]?|neznám[aoiy]?))`;
   const pattern=new RegExp(String.raw`(?:^|[.!]\s+)(${labels.join("|")})\s+(${negative}|${positive})(?=\s*(?:[.!]|$))`,"giu");
   for(const match of normalized(summary).trim().matchAll(pattern)){
     const rule=aliases.get(match[1].toLowerCase())!;
     const claimed=new RegExp(String.raw`^(?:${negative})$`,"iu").test(match[2])?"unavailable" as const:"available" as const;
     checked.push({metric:rule.metric,claimed,source:rule.state,contradiction:rule.state!=="unknown"&&rule.state!==claimed});
   }
 }
 const rejected=checked.filter(c=>c.contradiction);
 return {schema:"financeos-financial-availability-grounding-v1" as const,passed:rejected.length===0,
         checkedCount:checked.length,unknownSourceCount:checked.filter(c=>c.source==="unknown").length,
         rejectedCount:rejected.length,rejected,semanticVerified:false as const};
}

export const FINANCIAL_KNOWLEDGE_SCHEMA="financeos-financial-knowledge-v1" as const;
type KnowledgeUnit="CZK"|"percent"|"quantity";
type KnowledgeOrigin="recorded"|"declared"|"calculated";
const expectedUnit=(id:string):KnowledgeUnit=>id==="position-quantity"?"quantity":id==="budget-savings"||id==="portfolio-rate"||id==="goal-rate"?"percent":"CZK";
const origin=(id:string):KnowledgeOrigin=>id==="goal-capital"?"calculated":id==="goal-income"||id==="goal-rate"?"declared":id==="budget-savings"||id==="portfolio-rate"||id==="portfolio-profit"||id==="portfolio-net"||id==="portfolio-capital"?"calculated":"recorded";
/** Static metadata only: no account evidence or numerical values required.
 * A metric is available to the catalog only through its canonical finding ID. */
export function financialMetricCatalog(findingIds:readonly string[]){
 const result=scopes.flatMap(s=>s.metrics).filter(m=>findingIds.includes(m.finding)).map(m=>({id:m.id,label:m.aliases[0],findingId:m.finding,unit:expectedUnit(m.id)}));
 if(findingIds.includes("position-overview"))result.push({id:"position-quantity",label:"Evidované množství",findingId:"position-overview",unit:"quantity"});
 return result;
}
export type FinancialKnowledgeFact={id:string;label:string;findingId:string;unit:KnowledgeUnit;value:string|null;availability:Availability;findingStatus:LocalFinding["status"]|null;origin:KnowledgeOrigin};
/** Read-only projection of supported canonical finding text. Decimals remain
 * exact strings at displayed precision. No recomputation, inference, or extra
 * database query. The original source finding and its caveats remain primary. */
export function buildFinancialKnowledge(evidence:readonly LocalFinding[]){
 const facts:FinancialKnowledgeFact[]=activeMetrics(evidence).filter(rule=>evidence.some(f=>f.id===rule.finding)).map(rule=>{
   const unit=expectedUnit(rule.id);
   const rows=evidence.filter(f=>f.id===rule.finding);
   let state=availability(rule,evidence),value:string|null=null;
   const source=sourceValue(rule,evidence);
   if(state==="available"){
     const pair=source===null?null:JSON.parse(source) as [string,string];
     if(pair&&pair[0]===unit)value=pair[1];else state="unknown";
   }
   return {id:rule.id,label:rule.aliases[0],findingId:rule.finding,unit,value,availability:state,
     findingStatus:rows.length===1?rows[0].status:null,origin:origin(rule.id)};
 });
 if(evidence.some(f=>f.id==="position-overview")){
   const rows=evidence.filter(f=>f.id==="position-overview"),quantity=positionQuantity(evidence);
   facts.push({id:"position-quantity",label:"Evidované množství",findingId:"position-overview",unit:"quantity",value:quantity.value,availability:quantity.state,
     findingStatus:rows.length===1?rows[0].status:null,origin:"recorded"});
 }
 return {schema:FINANCIAL_KNOWLEDGE_SCHEMA,facts,sourceFindingIds:[...new Set(evidence.map(e=>e.id))],partial:true as const,semanticVerified:false as const};
}
