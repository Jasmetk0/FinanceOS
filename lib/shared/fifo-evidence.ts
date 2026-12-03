import {validCalendarDate} from "./time-machine.ts";
import {recordedReportDay} from "./recorded-report-day.ts";
import {compareRecordedAnniversary,type AnniversaryPosition} from "./securities-rule-reference.ts";
export type LotEvent={id:string;accountId:string;accountName:string;assetId:string|null;symbol:string|null;kind:string;occurredAt:string;quantity:number|null;amountCzk:number|null};
export type LotMatch={buyId:string;date:string;quantity:number;recordedCostCzk:number|null;holdingDays:number|null;anniversary:AnniversaryPosition};
export type SaleEvidence={id:string;accountName:string;assetId:string|null;symbol:string|null;date:string;quantity:number|null;recordedProceedsCzk:number|null;matchedCostCzk:number|null;differenceCzk:number|null;status:"matched"|"missing_amount"|"blocked";reason:string|null;matches:LotMatch[];matchCount:number;minHoldingDays:number|null;maxHoldingDays:number|null;anniversaryCounts:Record<AnniversaryPosition,number>};
const positive=(n:unknown):number|null=>typeof n==="number"&&Number.isFinite(n)&&n>0?n:null;
const units=(n:number|null)=>n===null?null:positive(Math.abs(n));
const date=(e:LotEvent)=>e.occurredAt.slice(0,10);
const stamp=(e:LotEvent)=>Date.parse(e.occurredAt);
function validStamp(e:LotEvent){return recordedReportDay(e.occurredAt)!==null&&Number.isFinite(stamp(e))&&(/^\d{4}-\d{2}-\d{2}$/.test(e.occurredAt)||/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(e.occurredAt));}
// Decimal quantities are represented as exact integers at a common scale.
 // This preserves the decimal representation of the imported JS number,
 // not any higher-precision original value lost during import.
function decimalParts(value:number){
 const [mantissa,exponent="0"]=value.toString().split("e");
 const [integer,fraction=""]=mantissa.split(".");
 return {digits:BigInt(integer+fraction),scale:fraction.length-Number(exponent)};
}
function decimalUnits(value:number,scale:number){
 const p=decimalParts(value);return p.digits*BigInt(10)**BigInt(scale-p.scale);
}
function calendarDays(from:string,to:string){
 if(!validCalendarDate(from)||!validCalendarDate(to)||from>to)return null;
 return (Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86400000;
}
type Lot={event:LotEvent;original:number;remaining:bigint;cost:number|null};
function finiteSum(values:readonly number[]):number|null{
 if(!values.length)return null;
 const sum=values.reduce((a,b)=>a+b,0);return Number.isFinite(sum)?sum:null;
}
function annualEvidence(sales:readonly SaleEvidence[]){
 const matched=sales.filter(s=>s.status==="matched");
 const proceeds=sales.flatMap(s=>s.recordedProceedsCzk===null?[]:[s.recordedProceedsCzk]);
 const differences=matched.map(s=>s.differenceCzk!);
 return {
   knownSaleProceedsCzk:finiteSum(proceeds),knownSaleProceedsCount:proceeds.length,
   missingSaleProceedsCount:sales.length-proceeds.length,
   matchedProceedsCzk:finiteSum(matched.map(s=>s.recordedProceedsCzk!)),
   matchedCostsCzk:finiteSum(matched.map(s=>s.matchedCostCzk!)),
   positiveDifferencesCzk:matched.length?finiteSum(differences.map(n=>Math.max(0,n))):null,
   negativeDifferencesCzk:matched.length?finiteSum(differences.map(n=>Math.min(0,n))):null,
   netDifferenceCzk:finiteSum(differences)
 };
}
function base(e:LotEvent):SaleEvidence{return {id:e.id,accountName:e.accountName,assetId:e.assetId,symbol:e.symbol,date:date(e),quantity:units(e.quantity),recordedProceedsCzk:positive(e.amountCzk),matchedCostCzk:null,differenceCzk:null,status:"blocked",reason:null,matches:[],matchCount:0,minHoldingDays:null,maxHoldingDays:null,anniversaryCounts:{before:0,boundary:0,after:0,unknown:0}};}
/** Illustrative FIFO, not a tax calculation; opening balances and corporate actions unknown. */
export function buildFifoEvidence(events:readonly LotEvent[],year:number,asOf:string,scope:"securities"|"crypto"="securities",full=false){
 const groups=new Map<string,LotEvent[]>(),unknownAccounts=new Set<string>(),results:SaleEvidence[]=[];
 const inYear=(e:LotEvent)=>recordedReportDay(e.occurredAt)?.slice(0,4)===String(year);
 // Unknown dates must remain in the dependency graph: an undated trade or
 // quantity movement can invalidate the cost basis of otherwise dated sales.
 // Count original ledger identities once even when a synthetic veto is added.
 const unassigned=new Map<string,LotEvent>();
 for(const e of events){
   const day=recordedReportDay(e.occurredAt);
   if(day!==null&&day>asOf)continue;
   if(day===null){
     const key=JSON.stringify([e.accountId,e.id]);
     if(!unassigned.has(key))unassigned.set(key,e);
   }
   if(e.assetId===null){
     unknownAccounts.add(e.accountId);
     if(e.kind==="sell"&&inYear(e))results.push({...base(e),reason:"Chybí identita instrumentu"});
     continue;
   }
   const key=JSON.stringify([e.accountId,e.assetId]);const group=groups.get(key)??[];group.push(e);groups.set(key,group);
 }
 for(const group of groups.values()){
   const trades=group.filter(e=>e.kind==="buy"||e.kind==="sell");
   if(!trades.some(e=>e.kind==="sell"&&inYear(e)))continue;
   // Conservative whole-group veto for ambiguous timestamps or unverified quantity changes.
   let blocked=unknownAccounts.has(group[0].accountId)?"Neidentifikované změny v účtu":group.some(e=>!validStamp(e))?"Neplatný čas":group.some(e=>e.kind!=="buy"&&e.kind!=="sell")?"Převod nebo jiná možná změna množství":group.some(e=>units(e.quantity)===null)?"Chybí platné množství":null;
   const byDay=new Map<string,{buy:number;sell:number;dateOnly:boolean}>();
   const byTime=new Set<number>();
   for(const e of trades){
     const day=byDay.get(date(e))??{buy:0,sell:0,dateOnly:false};if(e.kind==="buy")day.buy++;else day.sell++;
     day.dateOnly||=e.occurredAt.length===10;byDay.set(date(e),day);
     if(byTime.has(stamp(e)))blocked??="Nejednoznačné pořadí obchodů";
     byTime.add(stamp(e));
   }
   if([...byDay.values()].some(d=>d.dateOnly&&d.buy+d.sell>1))blocked??="Nejednoznačné pořadí obchodů";
   const ordered=[...trades].sort((a,b)=>stamp(a)-stamp(b)||a.id.localeCompare(b.id));
   // UTC order and stored calendar order must agree for holding-day evidence.
   if(ordered.some((e,i)=>i>0&&date(e)<date(ordered[i-1])))blocked??="Rozpor časového a kalendářního pořadí";
   let scale=0;
   if(!blocked)for(const e of ordered){const q=units(e.quantity);if(q!==null)scale=Math.max(scale,decimalParts(q).scale);}
   const lots:Lot[]=[];let cursor=0;
   for(const e of ordered){
     const q=units(e.quantity);
     if(e.kind==="buy"){
       if(!blocked&&q!==null)lots.push({event:e,original:q,remaining:decimalUnits(q,scale),cost:e.amountCzk===null?null:positive(-e.amountCzk)});
       continue;
     }
     const sale=base(e);
     if(!blocked&&q!==null){
       let remaining=decimalUnits(q,scale),cost=0,allCostKnown=true;
       let minDays:number|null=null,maxDays:number|null=null;
       const anniversaryCounts:Record<AnniversaryPosition,number>={before:0,boundary:0,after:0,unknown:0};
       while(remaining>BigInt(0)&&cursor<lots.length){
         const lot=lots[cursor],matched=remaining<lot.remaining?remaining:lot.remaining;
         const matchedQuantity=Number(matched.toString()+"e-"+scale);
         const rawPart=lot.cost===null?null:lot.cost*(matchedQuantity/lot.original);
         const part=rawPart!==null&&Number.isFinite(rawPart)&&rawPart>0?rawPart:null;
         const holdingDays=calendarDays(date(lot.event),date(e));
         const anniversary=scope==="securities"?compareRecordedAnniversary(date(lot.event),date(e),year):"unknown";
         anniversaryCounts[anniversary]++;
         if(holdingDays!==null){minDays=minDays===null?holdingDays:Math.min(minDays,holdingDays);maxDays=maxDays===null?holdingDays:Math.max(maxDays,holdingDays);}
         if(part===null||!Number.isFinite(part))allCostKnown=false;else cost+=part;
         sale.matchCount++;
         if(full||sale.matches.length<20)sale.matches.push({buyId:lot.event.id,date:date(lot.event),quantity:matchedQuantity,recordedCostCzk:part,holdingDays,anniversary});
         lot.remaining-=matched;remaining-=matched;
         if(lot.remaining===BigInt(0))cursor++;
       }
       if(remaining>BigInt(0))blocked="Nedostatek dříve evidovaných nákupů";
       else{
         sale.minHoldingDays=minDays;sale.maxHoldingDays=maxDays;sale.anniversaryCounts=anniversaryCounts;
         sale.matchedCostCzk=allCostKnown&&Number.isFinite(cost)?cost:null;
         if(sale.matchedCostCzk!==null&&sale.recordedProceedsCzk!==null){
           const diff=sale.recordedProceedsCzk-sale.matchedCostCzk;
           sale.differenceCzk=Number.isFinite(diff)?diff:null;
         }
         sale.status=sale.differenceCzk===null?"missing_amount":"matched";
         sale.reason=sale.status==="missing_amount"?"Chybí použitelná korunová částka":null;
       }
     }
     if(blocked){sale.reason=blocked;sale.matches=[];sale.matchCount=0;}
     if(inYear(e))results.push(sale);
   }
 }
 results.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
 const unassignedDateCount=unassigned.size;
 const unassignedSaleCount=[...unassigned.values()].filter(e=>e.kind==="sell").length;
 return {year,asOf,unassignedDateCount,unassignedSaleCount,annual:annualEvidence(results),saleCount:results.length,matchedCount:results.filter(s=>s.status==="matched").length,missingAmountCount:results.filter(s=>s.status==="missing_amount").length,blockedCount:results.filter(s=>s.status==="blocked").length,truncated:!full&&results.length>100,sales:full?results:results.slice(0,100)};
}
