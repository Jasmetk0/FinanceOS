import type {LocalAnalysisPeriod} from "./local-analysis-period.ts";
export const TRADE_KINDS=["buy","sell"] as const;
type Kind=typeof TRADE_KINDS[number];
type TradeMonth={month:string;kind:Kind;count:number;knownCount:number;knownCzk:number};
const index=(s:unknown)=>typeof s==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s)?Number(s.slice(0,4))*12+Number(s.slice(5,7))-1:NaN;
const month=(n:number)=>String(Math.floor(n/12)).padStart(4,"0")+"-"+String(n%12+1).padStart(2,"0");
export function tradeActivityScope(currentMonth:string,period:LocalAnalysisPeriod){
 const end=index(currentMonth);
 if(!Number.isInteger(end)||end<1900*12+24||end>2201*12||![3,6,12].includes(period))throw new RangeError("Invalid trade activity scope");
 return {from:month(end-period*2),split:month(end-period),until:currentMonth,previousTo:month(end-period-1),recentTo:month(end-1)};
}
export function parseTradeActivity(raw:unknown,period:LocalAnalysisPeriod){
 const fail=()=>new RangeError("Invalid trade activity evidence");
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw fail();
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==4||r.schema!=="financeos-trade-activity-v1"||r.period!==period||typeof r.currentMonth!=="string"||!Array.isArray(r.rows)||r.rows.length>period*4)throw fail();
 const scope=tradeActivityScope(r.currentMonth,period),seen=new Set<string>(),rows:TradeMonth[]=[];
 for(const rawRow of r.rows){
   if(!rawRow||typeof rawRow!=="object"||Array.isArray(rawRow)||Object.keys(rawRow).length!==5||
      !Number.isInteger(index(rawRow.month))||rawRow.month<scope.from||rawRow.month>=scope.until||
      !TRADE_KINDS.includes(rawRow.kind)||!Number.isSafeInteger(rawRow.count)||rawRow.count<1||
      !Number.isSafeInteger(rawRow.knownCount)||rawRow.knownCount<0||rawRow.knownCount>rawRow.count||
      typeof rawRow.knownCzk!=="number"||!Number.isFinite(rawRow.knownCzk)||rawRow.knownCzk<0||
      (rawRow.knownCount===0?rawRow.knownCzk!==0:rawRow.knownCzk<=0))throw fail();
   const key=rawRow.month+":"+rawRow.kind;if(seen.has(key))throw fail();seen.add(key);
   rows.push({month:rawRow.month,kind:rawRow.kind,count:rawRow.count,knownCount:rawRow.knownCount,knownCzk:rawRow.knownCzk});
 }
 function aggregate(kind:Kind,recent:boolean){
   const selected=rows.filter(v=>v.kind===kind&&(recent?v.month>=scope.split:v.month<scope.split));
   const count=selected.reduce((s,v)=>s+v.count,0),knownCount=selected.reduce((s,v)=>s+v.knownCount,0),knownCzk=selected.reduce((s,v)=>s+v.knownCzk,0);
   if(!Number.isSafeInteger(count)||!Number.isSafeInteger(knownCount)||!Number.isFinite(knownCzk))throw fail();
   return {count,knownCount,unknownCount:count-knownCount,knownCzk};
 }
 const byKey=new Map(rows.map(r=>[r.month+":"+r.kind,r]));
 const timeline=Array.from({length:period*2},(_,i)=>{
   const label=month(index(scope.from)+i);
   function value(kind:Kind){
     const row=byKey.get(label+":"+kind);
     const count=row?.count??0,knownCount=row?.knownCount??0;
     return {count,knownCount,unknownCount:count-knownCount,knownCzk:knownCount?row!.knownCzk:null};
   }
   return {month:label,buy:value("buy"),sell:value("sell")};
 });
 function regularity(recent:boolean){
   const selected=timeline.slice(recent?period:0,recent?period*2:period);
   const active=selected.filter(m=>m.buy.count>0);
   let longest=0,streak=0;
   for(const m of selected){streak=m.buy.count>0?streak+1:0;longest=Math.max(longest,streak);}
   return {months:period,buyMonths:active.length,monthsWithoutBuyRecords:period-active.length,
      fullyPricedBuyMonths:active.filter(m=>m.buy.unknownCount===0).length,
      longestObservedBuyStreak:longest};
 }
 return {scope,previous:{buy:aggregate("buy",false),sell:aggregate("sell",false)},recent:{buy:aggregate("buy",true),sell:aggregate("sell",true)},
   timeline,regularity:{previous:regularity(false),recent:regularity(true)}};

}
