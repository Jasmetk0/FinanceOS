import type {LocalAnalysis,LocalFinding} from "./local-analysis.ts";
import {parsePositionSymbol} from "./ai-position-evidence.ts";
import {tradeActivityScope} from "./trade-activity.ts";
export const TRADE_ANALYSIS_SCHEMA="financeos-selected-trades-v1" as const;
export type SelectedTradeRow={window:"previous"|"recent";kind:"buy"|"sell";count:number;amountCount:number;knownCzk:number;quantityCount:number;knownQuantity:number};
const count=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;
const safe=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER/100;
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
export function buildSelectedTradeAnalysis(symbol:string,currentMonth:string,assetCount:number,rows:readonly SelectedTradeRow[]):LocalAnalysis{
 if(parsePositionSymbol(symbol)!==symbol)throw Error("Invalid symbol");
 const scope=tradeActivityScope(currentMonth,6),findings:LocalFinding[]=[];
 const add=(kind:"buy"|"sell",status:LocalFinding["status"],detail:string)=>findings.push({id:"trades-"+kind,title:kind==="buy"?"Evidované nákupy aktiva":"Evidované prodeje aktiva",status,detail:"Ticker "+symbol+". "+detail});
 const unavailable=(detail:string)=>{add("buy","unavailable",detail);add("sell","unavailable",detail);return {schema:TRADE_ANALYSIS_SCHEMA,findings};};
 if(!count(assetCount)||assetCount>1)return unavailable("Ticker je nejednoznačný nebo evidence není použitelná. Různé identity aktiv se neslučují.");
 if(assetCount===0)return unavailable("Pro přesný ticker není evidováno aktivum.");
 const seen=new Set<string>();
 for(const row of rows){
   const key=row.window+":"+row.kind;
   if(!["previous","recent"].includes(row.window)||!["buy","sell"].includes(row.kind)||seen.has(key)||!count(row.count)||row.count===0||!count(row.amountCount)||!count(row.quantityCount)||row.amountCount>row.count||row.quantityCount>row.count||!safe(row.knownCzk)||!safe(row.knownQuantity)||(row.amountCount===0?row.knownCzk!==0:row.knownCzk<=0)||(row.quantityCount===0?row.knownQuantity!==0:row.knownQuantity<=0))return unavailable("Neplatný souhrn obchodů.");
   seen.add(key);
 }
 for(const kind of ["buy","sell"] as const){
   const relevant=rows.filter(r=>r.kind===kind);
   const detail=(window:"previous"|"recent",from:string,to:string)=>{
     const r=relevant.find(v=>v.window===window);
     if(!r)return from+" až "+to+": 0 evidovaných záznamů, částka a množství nedoloženy.";
     return from+" až "+to+": "+r.count+" záznamů; známý objem "+(r.amountCount?money(r.knownCzk):"nedoložen")+" ("+r.amountCount+"/"+r.count+"); známé absolutní množství "+(r.quantityCount?r.knownQuantity.toLocaleString("cs-CZ",{maximumFractionDigits:12}):"nedoloženo")+" ("+r.quantityCount+"/"+r.count+").";
   };
   const status=!relevant.length?"unavailable":relevant.length!==2||relevant.some(r=>r.amountCount!==r.count||r.quantityCount!==r.count)?"attention":"observed";
   add(kind,status,detail("previous",scope.from,scope.previousTo)+" "+detail("recent",scope.split,scope.recentTo)+" Období UTC, bez aktuálního měsíce. Objemy jsou absolutní známé částky se správným znaménkem v evidenci; množství je součet absolutních nenulových množství. Nejde o realizovaný zisk, nákladovou bázi, poplatkový rozklad, výnosnost ani důkaz úplné historie.");
 }
 return {schema:TRADE_ANALYSIS_SCHEMA,findings};
}
