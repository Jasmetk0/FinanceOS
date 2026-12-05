import type {LocalFinding} from "../shared/local-analysis.ts";
import {canonicalFinancialSuffixQuantity,financialSuffixQuantityPattern} from "./ai-numeric-grounding.ts";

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
 const rules=activeMetrics(evidence);
 const aliases=new Map<string,Metric>();
 for(const rule of rules)for(const label of rule.aliases)aliases.set(label.toLowerCase(),rule);
 const labels=[...aliases.keys()].sort((a,b)=>b.length-a.length).map(literal);
 const checked:{metric:string;reason:"missing-source"|"different-value"|null}[]=[];
 if(labels.length){
   // Longest aliases first, so "čisté vklady" cannot be read as "vklady".
   // Only explicit suffix amounts / percentages and fixed connectors.
   const pattern=new RegExp(String.raw`(?<![\p{L}\d_])(${labels.join("|")})(?![\p{L}\d_])\s*(?::\s*|(?:je|jsou|činí|dosahuje|dosahují|byl|byla|bylo|byly|představuje)\s+)?(${q})`,"giu");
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
