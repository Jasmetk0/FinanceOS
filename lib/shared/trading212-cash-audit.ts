type Obj=Record<string,unknown>;
const obj=(x:unknown):Obj=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Obj:{};
const finite=(x:unknown):number|null=>typeof x==="number"&&Number.isFinite(x)?x:null;
const currency=(x:unknown):string|null=>typeof x==="string"&&/^[A-Z]{3}$/.test(x)&&x!=="GBX"&&x!=="XXX"?x:null;
function parse(raw:unknown){if(typeof raw!=="string"||raw.length>1000000)return {};try{return obj(JSON.parse(raw));}catch{return {};}}
export type CashAuditInput={id:string;date:string;symbol:string|null;kind:string;category:string|null;amount:number|null;currency:string;amountCzk:number|null;raw:unknown};
export type CashAuditStatus="wallet_match"|"wallet_conflict"|"order_value_only"|"trade_value_only"|"unresolved"|"nontrade";
export function inspectTradeCash(row:CashAuditInput){
 const raw=parse(row.raw),fill=obj(raw.fill),order=obj(raw.order),wallet=obj(fill.walletImpact),instrument=obj(order.instrument);
 const net=finite(wallet.netValue),walletCurrency=currency(wallet.currency);
 const quantity=finite(fill.quantity),price=finite(fill.price),tradeCurrency=currency(instrument.currency);
 const orderValue=finite(order.filledValue),orderCurrency=currency(order.currency);
 const product=quantity!==null&&price!==null&&price>0?Math.abs(quantity)*price:null;
 const gross=product!==null&&Number.isFinite(product)&&product>0&&tradeCurrency?{amount:product,currency:tradeCurrency}:null;
 const walletValue=net!==null&&walletCurrency?{amount:net,currency:walletCurrency}:null;
 const orderAmount=orderValue!==null&&orderCurrency?{amount:orderValue,currency:orderCurrency}:null;
 let status:CashAuditStatus="unresolved";
 if(row.category==="trading212_order_review"||(typeof fill.type==="string"&&fill.type!=="TRADE"))status="nontrade";
 else if(fill.type==="TRADE"&&(row.kind==="buy"||row.kind==="sell")&&order.side===(row.kind==="buy"?"BUY":"SELL")){
   if(walletValue!==null){
     // Provider sign convention is not inferred; test recorded direction and native magnitude.
     const expected=row.kind==="buy"?-Math.abs(net!):Math.abs(net!);
     status=row.amount!==null&&row.currency===walletValue.currency&&Math.abs(row.amount-expected)<=Math.max(1e-8,Math.abs(expected)*1e-12)?"wallet_match":"wallet_conflict";
   }else if(orderAmount!==null)status="order_value_only";
   else if(gross!==null)status="trade_value_only";
 }
 return {id:row.id,date:row.date,symbol:row.symbol,kind:row.kind,status,recorded:{amount:row.amount,currency:row.currency,amountCzk:row.amountCzk},walletValue,orderAmount,gross,
  missingCzk:row.amountCzk===null};
}
export function summarizeTradeCash(rows:readonly CashAuditInput[]){
 const counts:Record<CashAuditStatus,number>={wallet_match:0,wallet_conflict:0,order_value_only:0,trade_value_only:0,unresolved:0,nontrade:0};
 let missingCzk=0;
 const details=rows.map(row=>{const d=inspectTradeCash(row);counts[d.status]++;if(d.missingCzk)missingCzk++;return d;});
 details.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
 return {count:rows.length,counts,missingCzk,truncated:rows.length>100,details:details.slice(0,100)};
}
