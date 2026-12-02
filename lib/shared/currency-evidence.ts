export const UNKNOWN_CURRENCY="Neurčeno";
// Explicit presentation allowlist; not a claim that every currency has a CNB fixing.
const fiat=new Set("CZK USD EUR GBP CHF JPY CAD AUD NZD SEK NOK DKK PLN HUF RON BGN CNY HKD SGD KRW INR IDR MYR PHP THB TWD TRY ZAR BRL MXN ILS ISK AED SAR RUB RSD UAH VND".split(" "));
export function currencyBucket(raw:unknown){
 if(typeof raw!=="string")return UNKNOWN_CURRENCY;
 const s=raw.trim();
 if(s==="GBp"||s.toUpperCase()==="GBX")return "GBP";
 const code=s.toUpperCase();
 return fiat.has(code)?code:UNKNOWN_CURRENCY;
}
export type CurrencyEvidenceRow={assetClass:string;provider:string;instrumentCurrency:string;valuationCurrency:string;valueCzk:number;holdingCount:number};
export function summarizeCurrencyEvidence(input:readonly CurrencyEvidenceRow[]){
 const instrument=new Map<string,number>(),valuation=new Map<string,number>(),pairs=new Map<string,{instrumentCurrency:string;valuationCurrency:string;valueCzk:number;holdingCount:number}>();
 let totalCzk=0,holdingCount=0;
 for(const r of input){
   if(!Number.isFinite(r.valueCzk)||r.valueCzk<=0||!Number.isInteger(r.holdingCount)||r.holdingCount<=0)throw new RangeError("Neplatná evidence měny.");
   const a=currencyBucket(r.instrumentCurrency),b=currencyBucket(r.valuationCurrency);
   totalCzk+=r.valueCzk;holdingCount+=r.holdingCount;
   instrument.set(a,(instrument.get(a)??0)+r.valueCzk);
   valuation.set(b,(valuation.get(b)??0)+r.valueCzk);
   const id=JSON.stringify([a,b]);
   const pair=pairs.get(id)??{instrumentCurrency:a,valuationCurrency:b,valueCzk:0,holdingCount:0};
   pair.valueCzk+=r.valueCzk;pair.holdingCount+=r.holdingCount;pairs.set(id,pair);
 }
 if(!Number.isFinite(totalCzk))throw new RangeError("Neplatný součet měn.");
 const rank=(m:Map<string,number>)=>[...m].map(([currency,valueCzk])=>({currency,valueCzk,weightPct:100*(valueCzk/totalCzk)})).sort((a,b)=>b.valueCzk-a.valueCzk||a.currency.localeCompare(b.currency));
 return {totalCzk,holdingCount,instrument:rank(instrument),valuation:rank(valuation),
   pairs:[...pairs.values()].sort((a,b)=>b.valueCzk-a.valueCzk||a.instrumentCurrency.localeCompare(b.instrumentCurrency)||a.valuationCurrency.localeCompare(b.valuationCurrency)),
   unknownInstrumentCzk:instrument.get(UNKNOWN_CURRENCY)??0,unknownValuationCzk:valuation.get(UNKNOWN_CURRENCY)??0};
}
