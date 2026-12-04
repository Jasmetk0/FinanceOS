import {classifyTrading212Distribution} from "./trading212-distribution.ts";
import {recordedReportDay} from "./recorded-report-day.ts";
type Obj=Record<string,unknown>;
const obj=(x:unknown):Obj=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Obj:{};
function parse(raw:unknown):Obj{
 if(typeof raw!=="string"||raw.length>1000000)return {};
 try{return obj(JSON.parse(raw));}catch{return {};}
}
const numeric=(n:unknown):number|null=>typeof n==="number"&&Number.isFinite(n)?n:null;
const currency=(c:unknown):string|null=>typeof c==="string"&&/^[A-Z]{3}$/.test(c)&&c!=="GBX"&&c!=="XXX"?c:null;
export type DistributionInput={id:string;accountId:string;provider:string;symbol:string|null;date:string;kind:"dividend"|"withholding";amountCzk:number|null;raw:unknown;duplicateReference?:boolean};
const referenceValue=(raw:Obj):string|null=>typeof raw.reference==="string"&&raw.reference.trim()&&raw.reference.length<=200?raw.reference:null;
export function distributionReference(raw:unknown):string|null{return referenceValue(parse(raw));}
export function extractDistribution(row:DistributionInput){
 const raw=row.provider==="trading212"&&row.kind==="dividend"?parse(row.raw):{};
 const instrument=obj(raw.instrument);
 const type=typeof raw.type==="string"&&raw.type.length<=100?raw.type:null;
 const classification:"withholding"|"unknown"|"ordinary"|"other"=row.kind==="withholding"?"withholding":type===null?"unknown":classifyTrading212Distribution(type).kind==="dividend"?"ordinary":"other";
 const dateMatches=recordedReportDay(row.date)===row.date&&recordedReportDay(raw.paidOn)===row.date;
 const nativeCurrency=currency(instrument.currency);
 const tickerCurrency=currency(raw.tickerCurrency);
 const quoteCurrency=nativeCurrency&&tickerCurrency&&nativeCurrency===tickerCurrency?nativeCurrency:null;
 const identityMatches=typeof raw.ticker==="string"&&raw.ticker!==""&&raw.ticker===instrument.ticker;
 const reference=referenceValue(raw);
 const quantity=numeric(raw.quantity),perShare=numeric(raw.grossAmountPerShare);
 const product=quantity!==null&&quantity>0&&perShare!==null&&perShare>0?quantity*perShare:null;
 const grossCandidate=classification==="ordinary"&&dateMatches&&identityMatches&&reference&&quoteCurrency&&product!==null&&Number.isFinite(product)&&product>0?{currency:quoteCurrency,amount:product}:null;
 const paid=numeric(raw.amount),paidCurrency=currency(raw.currency);
 const accountAmount=dateMatches&&identityMatches&&reference&&paid!==null&&paidCurrency?{currency:paidCurrency,amount:paid}:null;
 const isin=typeof instrument.isin==="string"&&/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(instrument.isin)&&identityMatches?instrument.isin:null;
 return {id:row.id,provider:row.provider,symbol:row.symbol,date:row.date,classification,type,reference,isin,
  grossCandidate,accountAmount,duplicateReference:false,recordedCzk:numeric(row.amountCzk)};
}
export function summarizeDistributionEvidence(rows:readonly DistributionInput[],full=false){
 const details=rows.map(extractDistribution);
 const refs=new Map<string,number>();
 const key=(i:number,reference:string)=>JSON.stringify([rows[i].provider,rows[i].accountId,reference]);
 for(let i=0;i<details.length;i++){const ref=details[i].reference;if(ref){const k=key(i,ref);refs.set(k,(refs.get(k)??0)+1);}}
 const counts={ordinary:0,other:0,unknown:0,withholding:0};
 const sums=new Map<string,{metric:"gross"|"account";currency:string;amount:number;count:number}>();
 let taxSum=0,taxKnown=0,taxMissing=0,duplicateCount=0,grossCount=0;
 for(let i=0;i<details.length;i++){
   const d=details[i];counts[d.classification]++;
   if(d.classification==="withholding"){
     if(d.recordedCzk===null)taxMissing++;else{taxKnown++;taxSum+=d.recordedCzk;}
     continue;
   }
   if(d.reference&&(rows[i].duplicateReference===true||(refs.get(key(i,d.reference))??0)>1)){duplicateCount++;d.duplicateReference=true;d.grossCandidate=null;d.accountAmount=null;}
   if(d.classification!=="ordinary")continue;
   if(d.grossCandidate)grossCount++;
   for(const [metric,value] of [["gross",d.grossCandidate],["account",d.accountAmount]] as const){
     if(!value)continue;
     const k=metric+":"+value.currency,total=sums.get(k)??{metric,currency:value.currency,amount:0,count:0};
     total.amount+=value.amount;total.count++;sums.set(k,total);
   }
 }
 return {counts,grossCount,duplicateCount,tax:{knownCzk:taxKnown&&Number.isFinite(taxSum)?taxSum:null,knownCount:taxKnown,missingCount:taxMissing},
  totals:[...sums.values()].sort((a,b)=>a.metric.localeCompare(b.metric)||a.currency.localeCompare(b.currency)).map(x=>({...x,amount:Number.isFinite(x.amount)?x.amount:null})),
  recordCount:rows.length,truncated:!full&&rows.length>100,details:details.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id)).slice(0,full?details.length:100)};
}
