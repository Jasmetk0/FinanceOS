import {recordedReportDay} from "./recorded-report-day.ts";
type Obj=Record<string,unknown>;
const obj=(x:unknown):Obj=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Obj:{};
function rawOrder(raw:unknown){
 if(typeof raw!=="string"||raw.length>1000000)return {};
 try{return obj(JSON.parse(raw));}catch{return {};}
}
export function explicitFillType(raw:unknown){
 const type=obj(rawOrder(raw).fill).type;
 return typeof type==="string"?type:null;
}
export type GrossSaleInput={id:string;accountId:string;provider:string;assetId:string|null;symbol:string|null;date:string;quantity:number|null;raw:unknown;duplicateFill?:boolean};
type Reason="unsupported_provider"|"unknown_instrument"|"missing_fill"|"not_trade"|"inconsistent_fill"|"unknown_currency"|"invalid_amount"|"duplicate_fill";
type Candidate={fillId:string;currency:string;quantity:number;price:number;amount:number};
type Extracted={candidate:Candidate|null;reason:Reason|null};
const fail=(reason:Reason):Extracted=>({candidate:null,reason});
const fillKey=(id:unknown)=>typeof id==="number"&&Number.isSafeInteger(id)&&id>0?String(id):typeof id==="string"&&/^[1-9]\d{0,39}$/.test(id)?id:null;
/** Same identity parser for in-memory and all-date database evidence. */
export function grossSaleFillId(raw:unknown):string|null{return fillKey(obj(rawOrder(raw).fill).id);}
export function extractGrossCandidate(row:GrossSaleInput):Extracted{
 if(row.provider!=="trading212")return fail("unsupported_provider");
 if(row.assetId===null)return fail("unknown_instrument");
 const raw=rawOrder(row.raw),fill=obj(raw.fill),order=obj(raw.order),instrument=obj(order.instrument);
 if(!Object.keys(fill).length||!Object.keys(order).length)return fail("missing_fill");
 if(fill.type!=="TRADE")return fail("not_trade");
 const fillId=fillKey(fill.id),quantity=typeof fill.quantity==="number"?Math.abs(fill.quantity):NaN,price=typeof fill.price==="number"?fill.price:NaN;
 const filledAt=typeof fill.filledAt==="string"?fill.filledAt:"";
 if(!fillId||order.side!=="SELL"||!(order.status==="FILLED"||order.status==="PARTIALLY_FILLED")||
   recordedReportDay(row.date)!==row.date||recordedReportDay(filledAt)!==row.date||
   row.quantity===null||Math.abs(row.quantity)!==quantity)return fail("inconsistent_fill");
 const currency=instrument.currency;
 if(typeof currency!=="string"||!(/^[A-Z]{3}$/).test(currency)||currency==="GBX"||currency==="XXX")return fail("unknown_currency");
 const amount=quantity*price;
 if(![quantity,price,amount].every(n=>Number.isFinite(n)&&n>0))return fail("invalid_amount");
 return {candidate:{fillId,currency,quantity,price,amount},reason:null};
}
export function summarizeGrossSales(rows:readonly GrossSaleInput[],full=false){
 const counts=new Map<string,number>();
 const key=(row:GrossSaleInput,id:string)=>JSON.stringify([row.accountId,row.provider,id]);
 for(const row of rows){
   if(row.provider!=="trading212")continue;
   const id=grossSaleFillId(row.raw);
   if(id!==null){const k=key(row,id);counts.set(k,(counts.get(k)??0)+1);}
 }
 const reasons:Partial<Record<Reason,number>>={};
 const totals=new Map<string,{currency:string;count:number;amount:number}>();
 const details=rows.map(row=>{
   let {candidate,reason}=extractGrossCandidate(row);
   if(candidate&&(row.duplicateFill===true||(counts.get(key(row,candidate.fillId))??0)>1)){candidate=null;reason="duplicate_fill";}
   if(!candidate){const why=reason??"invalid_amount";reasons[why]=(reasons[why]??0)+1;}
   else{const total=totals.get(candidate.currency)??{currency:candidate.currency,count:0,amount:0};total.count++;total.amount+=candidate.amount;totals.set(candidate.currency,total);}
   return {id:row.id,symbol:row.symbol,date:row.date,provider:row.provider,candidate,reason};
 });
 const currencies=[...totals.values()].sort((a,b)=>a.currency.localeCompare(b.currency)).map(t=>({...t,amount:Number.isFinite(t.amount)?t.amount:null}));
 const candidateCount=currencies.reduce((sum,t)=>sum+t.count,0);
 return {saleCount:rows.length,candidateCount,unresolvedCount:rows.length-candidateCount,currencies,reasons,
   details:details.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id)).slice(0,full?details.length:100),truncated:!full&&rows.length>100};
}
