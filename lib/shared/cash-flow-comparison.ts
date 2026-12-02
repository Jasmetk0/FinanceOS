import type {LocalAnalysisPeriod} from "./local-analysis-period.ts";
type MonthRow={month:string;grossCzk:number;netCzk:number};
const index=(s:string)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(s)?Number(s.slice(0,4))*12+Number(s.slice(5,7))-1:NaN;
const month=(n:number)=>String(Math.floor(n/12)).padStart(4,"0")+"-"+String(n%12+1).padStart(2,"0");
export function buildCashFlowComparisonEvidence(rows:readonly MonthRow[],currentMonth:string,period:LocalAnalysisPeriod){
 const end=index(currentMonth);
 if(!Number.isInteger(end)||![3,6,12].includes(period))throw new RangeError("Invalid cash-flow comparison scope");
 const selected=rows.filter(r=>index(r.month)>=end-2*period&&index(r.month)<end).map(r=>({month:r.month,grossCzk:r.grossCzk,netCzk:r.netCzk}));
 return {schema:"financeos-cash-flow-comparison-v1" as const,currentMonth,period,rows:selected};
}
/** Missing monthly evidence is not zero. Only compare adjacent, fully
 * represented calendar windows, excluding the current (partial) month. */
export function parseCashFlowComparison(raw:unknown,period:LocalAnalysisPeriod){
 const fail=()=>new RangeError("Invalid cash-flow comparison");
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw fail();
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==4||r.schema!=="financeos-cash-flow-comparison-v1"||r.period!==period||
 ![3,6,12].includes(period)||typeof r.currentMonth!=="string"||!Array.isArray(r.rows)||r.rows.length>2*period)throw fail();
 const end=index(r.currentMonth);
 if(!Number.isInteger(end)||end<1900*12+24||end>2201*12)throw fail();
 const seen=new Map<number,MonthRow>();
 for(const value of r.rows){
   if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==3||
      typeof value.month!=="string"||typeof value.grossCzk!=="number"||typeof value.netCzk!=="number"||
      !Number.isFinite(value.grossCzk)||!Number.isFinite(value.netCzk))throw fail();
   const i=index(value.month);
   if(!Number.isInteger(i)||i<end-2*period||i>=end||seen.has(i))throw fail();
   seen.set(i,{month:value.month,grossCzk:value.grossCzk,netCzk:value.netCzk});
 }
 function window(start:number){
   const rows=Array.from({length:period},(_,i)=>seen.get(start+i));
   const observed=rows.filter((v):v is MonthRow=>v!==undefined);
   const full=observed.length===period;
   const gross=observed.reduce((sum,v)=>sum+v.grossCzk,0),net=observed.reduce((sum,v)=>sum+v.netCzk,0);
   if(!Number.isFinite(gross)||!Number.isFinite(net))throw fail();
   const rate=gross>0?net/gross*100:null;
   return {from:month(start),to:month(start+period-1),observedMonths:observed.length,expectedMonths:period,
      missingMonths:rows.flatMap((v,i)=>v?[]:[month(start+i)]),
      grossCzk:full?gross:null,netCzk:full?net:null,savingsRatePct:full&&rate!==null&&Number.isFinite(rate)?rate:null};
 }
 const previous=window(end-2*period),recent=window(end-period);
 const delta=(a:number|null,b:number|null)=>a===null||b===null||!Number.isFinite(a-b)?null:a-b;
 return {previous,recent,delta:{grossCzk:delta(recent.grossCzk,previous.grossCzk),netCzk:delta(recent.netCzk,previous.netCzk),
 savingsRatePp:delta(recent.savingsRatePct,previous.savingsRatePct)}};
}
