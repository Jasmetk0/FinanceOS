import type {LocalAnalysis,LocalFinding} from "./local-analysis.ts";
export const POSITION_ANALYSIS_SCHEMA="financeos-position-analysis-v1" as const;
export function parsePositionSymbol(v:unknown):string|null{
 return typeof v==="string"&&/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(v)?v:null;
}
export type PositionEvidence={assetCount:number;holdingCount:number;quantityCount:number;quantity:number|null;valueCount:number;valueCzk:number|null;pnlCount:number;pnlCzk:number|null};
const count=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const safe=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER/100;
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
export function buildPositionAnalysis(symbol:string,p:PositionEvidence):LocalAnalysis{
 if(parsePositionSymbol(symbol)!==symbol)throw Error("Invalid symbol");
 const findings:LocalFinding[]=[];
 const add=(id:string,title:string,status:LocalFinding["status"],detail:string)=>findings.push({id,title,status,detail:"Ticker "+symbol+". "+detail});
 const unavailable=(detail:string)=>{
   add("position-overview","Evidovaná investiční pozice","unavailable",detail);
   add("position-pnl","Evidovaný nerealizovaný výsledek","unavailable","Nerealizovaný výsledek nelze pro tento výběr doložit.");
   return {schema:POSITION_ANALYSIS_SCHEMA,findings};
 };
 if(![p.assetCount,p.holdingCount,p.quantityCount,p.valueCount,p.pnlCount].every(count)||p.assetCount>p.holdingCount||[p.quantityCount,p.valueCount,p.pnlCount].some(n=>n>p.holdingCount))return unavailable("Neplatný souhrn evidence.");
 if(p.assetCount===0)return unavailable("Pro přesný ticker není evidována pozice. Neznamená to nulovou hodnotu ani úplnou historii obchodů.");
 if(p.assetCount!==1)return unavailable("Ticker odpovídá více evidovaným identitám aktiv; hodnoty se neslučují. Ověř konkrétní pozici v Investicích.");
 const value=p.valueCount===p.holdingCount&&safe(p.valueCzk)?money(p.valueCzk):"nedoložena";
 const quantity=p.quantityCount===p.holdingCount&&safe(p.quantity)?p.quantity.toLocaleString("cs-CZ",{maximumFractionDigits:12}):"nedoloženo";
 add("position-overview","Evidovaná investiční pozice",value==="nedoložena"||quantity==="nedoloženo"?"attention":"observed",
   "Evidovaná hodnota: "+value+". Evidované množství: "+quantity+". Počet evidovaných řádků pozice: "+p.holdingCount+". Jde o součet stejné identity aktiva; ocenění nemusí být aktuální. Bez tržní ceny, váhy portfolia a nezávislého ověření.");
 const pnl=p.pnlCount>0&&safe(p.pnlCzk)?money(p.pnlCzk):null;
 add("position-pnl","Evidovaný nerealizovaný výsledek",pnl===null?"unavailable":p.pnlCount===p.holdingCount?"observed":"attention",
   pnl===null?"Chybí použitelný nerealizovaný výsledek. Neznamená to nulový zisk či ztrátu.":"Součet známého nerealizovaného výsledku: "+pnl+". Doložené řádky: "+p.pnlCount+" z "+p.holdingCount+". Nejde o realizovaný zisk, celkovou výnosnost, XIRR ani daňový výpočet.");
 return {schema:POSITION_ANALYSIS_SCHEMA,findings};
}
