/** Local, deterministic evidence report. Inputs are narrow numeric aggregates,
 * not provider payloads or user text. No generated investment recommendations. */
export type LocalAnalysisInput={
  holdingValuesCzk:readonly number[];
  accountCount:number;
  staleAccountCount:number;
  unreconciledAccountCount:number;
  unclassifiedFlowCount:number;
  performanceAccountCount:number;
  performanceStaleCount:number;
  recentMonths:readonly {incomeCzk:number;giftsCzk:number;interestCzk:number;cashbackCzk:number;netCzk:number}[];
};
export type LocalFinding={id:string;status:"observed"|"attention"|"unavailable";title:string;detail:string};
export type LocalAnalysis={schema:"financeos-local-analysis-v1";findings:LocalFinding[]};
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:1})+" %";
export function analyzeLocalEvidence(input:LocalAnalysisInput):LocalAnalysis{
 const findings:LocalFinding[]=[];
 const add=(id:string,status:LocalFinding["status"],title:string,detail:string)=>findings.push({id,status,title,detail});
 const values=input.holdingValuesCzk;
 const positive=values.filter(v=>Number.isFinite(v)&&v>0).sort((a,b)=>b-a);
 const total=positive.reduce((a,b)=>a+b,0);
 if(!values.every(Number.isFinite)||!Number.isFinite(total)||total<=0){
   add("concentration","unavailable","Koncentrace pozic","Nejsou dostupné použitelné kladné hodnoty pozic.");
 }else{
   const largest=100*(positive[0]/total);
   const topThree=100*(positive.slice(0,3).reduce((a,b)=>a+b,0)/total);
   add("concentration",largest>=25?"attention":"observed","Koncentrace pozic",
     "Největší kladná pozice: "+pct(largest)+". Tři největší: "+pct(topThree)+". Základ tvoří součet kladných evidovaných pozic, nikoliv čisté jmění. Nejde o koncentraci emitentů ani ETF look-through.");
 }
 if(input.accountCount===0)add("freshness","unavailable","Aktuálnost ocenění","Nejsou evidované účty.");
 else add("freshness",input.staleAccountCount>0?"attention":"observed","Aktuálnost ocenění",
   input.staleAccountCount+" z "+input.accountCount+" účtů má zastaralou nebo neznámou aktuálnost ocenění.");
 if(input.accountCount===0)add("reconciliation","unavailable","Sesouhlasení hodnot","Nejsou evidované účty.");
 else add("reconciliation",input.unreconciledAccountCount>0?"attention":"observed","Sesouhlasení hodnot",
   input.unreconciledAccountCount+" účtů vykazuje evidovaný rozdíl se stavem varování. Nulový počet není nezávislým potvrzením správnosti.");
 if(input.performanceAccountCount===0)add("performance","unavailable","Úplnost výkonnosti","Nejsou evidované investiční účty.");
 else add("performance",input.unclassifiedFlowCount||input.performanceStaleCount?"attention":"observed","Úplnost výkonnosti",
   "Nedoložené cash-flow záznamy: "+input.unclassifiedFlowCount+". Investiční účty bez aktuálního ocenění: "+input.performanceStaleCount+". Úplnost historie nelze z těchto počtů samostatně prokázat.");
 const months=input.recentMonths.slice(-3);
 const gross=months.reduce((sum,m)=>sum+m.incomeCzk+m.giftsCzk+m.interestCzk+m.cashbackCzk,0);
 const net=months.reduce((sum,m)=>sum+m.netCzk,0);
 if(!months.length||!Number.isFinite(gross)||!Number.isFinite(net)||gross<=0||!Number.isFinite(net/gross*100))
   add("cashflow","unavailable","Míra úspor","Chybí kladný evidovaný příjem potřebný k výpočtu.");
 else add("cashflow","observed","Míra úspor",
   pct(net/gross*100)+" podle posledních "+months.length+" dostupných měsíčních souhrnů cash flow. Jde o evidované toky, nikoliv ověřený úplný osobní rozpočet; poslední měsíc může být neúplný.");
 return {schema:"financeos-local-analysis-v1",findings};
}


/** Plain-text report of the exact already-calculated findings, without
 * recomputing or requesting another dataset. The timestamp identifies
 * when the report was received, not when each account was valued. */
export function formatLocalAnalysis(report:LocalAnalysis,receivedAt:string):string{
 if(report.schema!=="financeos-local-analysis-v1"||!Number.isFinite(Date.parse(receivedAt)))
   throw new RangeError("Invalid local analysis");
 const statuses={observed:"Zjištěno",attention:"Ke kontrole",unavailable:"Nedoloženo"};
 return ["FinanceOS – lokální analytický přehled","Přijato (UTC): "+new Date(receivedAt).toISOString(),
   "Pravidlová analýza evidovaných dat; bez externího AI modelu.",
   "Hranice koncentrace 25 % je orientační, nikoliv investiční doporučení.",
   "",...report.findings.flatMap(f=>[f.title+" — "+statuses[f.status],f.detail,""]),
   "Report obsahuje osobní finanční informace. Před sdílením jej zkontroluj.",""].join("\r\n");
}
