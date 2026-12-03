import type {LocalAnalysis,LocalFinding} from "./local-analysis.ts";
export const HISTORY_ANALYSIS_SCHEMA="financeos-history-analysis-v1" as const;
export type HistoryValue={date:string;valueCzk:number};
const day=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function historyWindow(asOf:string){
 if(!day(asOf))throw Error("Invalid date");
 return {from:new Date(Date.parse(asOf)-365*86400000).toISOString().slice(0,10),until:asOf};
}
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
const safe=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER/100;
export function buildHistoryAnalysis(asOf:string,accountCount:number,rows:readonly HistoryValue[]):LocalAnalysis{
 const {from,until}=historyWindow(asOf),findings:LocalFinding[]=[];
 const add=(id:string,title:string,status:LocalFinding["status"],detail:string)=>findings.push({id,title,status,detail});
 const unavailable=(detail:string)=>{
   add("history-values","Historické evidované hodnoty","unavailable",detail);
   add("history-drawdown","Pokles evidované hodnoty","unavailable","Chybí srovnatelné evidované hodnoty pro měření poklesu.");
   return {schema:HISTORY_ANALYSIS_SCHEMA,findings};
 };
 if(!Number.isSafeInteger(accountCount)||accountCount<0||rows.length>365||rows.some((p,i)=>!day(p.date)||p.date<from||p.date>=until||!safe(p.valueCzk)||(i>0&&p.date<=rows[i-1].date)))return unavailable("Neplatná evidence historických hodnot.");
 if(!accountCount||!rows.length)return unavailable("V období "+from+" až před "+until+" UTC není použitelný společný denní snímek všech nyní evidovaných investičních účtů.");
 const first=rows[0],last=rows[rows.length-1];
 let peak=first,max=first,worst:{peak:HistoryValue;trough:HistoryValue;fraction:number}|null=null;
 for(const p of rows){
   if(p.valueCzk>max.valueCzk)max=p;
   if(p.valueCzk>peak.valueCzk)peak=p;
   if(peak.valueCzk>0&&p.date>peak.date){
     const fraction=(peak.valueCzk-p.valueCzk)/peak.valueCzk;
     if(!worst||fraction>worst.fraction)worst={peak,trough:p,fraction};
   }
 }
 const coverage=rows.length===365?"observed":"attention";
 add("history-values","Historické evidované hodnoty",coverage,"Období "+from+" až před "+until+" UTC. Použitelné společné snímky "+rows.length+" z 365 dnů; "+accountCount+" nyní evidovaných investičních účtů. První "+first.date+": "+money(first.valueCzk)+". Poslední "+last.date+": "+money(last.valueCzk)+". Nejvyšší pozorovaná hodnota "+max.date+": "+money(max.valueCzk)+". Nejde o celoživotní maximum ani aktuální ocenění. Bez doplnění chybějících dnů, bez rekonstrukce a bez očištění o peněžní toky.");
 if(rows.length<2||!worst)add("history-drawdown","Pokles evidované hodnoty","unavailable","Chybí alespoň dva časově uspořádané snímky s kladnou výchozí hodnotou pro procentní pokles.");
 else{
   const fromMax=max.valueCzk>0?(max.valueCzk-last.valueCzk)/max.valueCzk*100:null;
   add("history-drawdown","Pokles evidované hodnoty",coverage,"Největší pozorovaný procentní pokles mezi dostupnými snímky: "+pct(worst.fraction*100)+"; "+worst.peak.date+" ("+money(worst.peak.valueCzk)+") až "+worst.trough.date+" ("+money(worst.trough.valueCzk)+"). Poslední snímek pod pozorovaným maximem: "+(fromMax===null?"nedoloženo":pct(fromMax))+". Výběry, vklady i změny evidence mohou měnit hodnotu; nejde o výkonnostní drawdown, investiční ztrátu ani odhad skutečného maxima mezi snímky.");
 }
 return {schema:HISTORY_ANALYSIS_SCHEMA,findings};
}
