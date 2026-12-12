import { normalizeCurrencyAmount } from "../shared/finance-normalization.mjs";

type Row = Record<string, unknown>;
type Rates = Record<string, number>;
type Balance = {
  cashCzk: number;
  units: Record<string,number>;
  fixings: Rates;
  missing: string[];
  negative: string[];
};
type Movement = {currency:string; amount:number; recordedCzk:number};

/**
 * Price the remaining cash each day, independently of the original cash-flow
 * valuation. A conversion changes two currency balances. Its legs do not
 * become an additional gain, withdrawal or deposit here.
 */
export async function reconstructTrading212Cash(
  days: readonly string[],
  rows: readonly Row[],
  ratesFor: (date:string)=>Promise<Rates>,
  previous: (date:string)=>Row,
) {
  const byDay=new Map<string,Movement[]>();
  let invalid=0, mismatches=0;
  const calendar=new Set(days);
  for(const row of rows){
    const date=String(row.day);
    if(!calendar.has(date) || typeof row.currency!=="string" || !/^[A-Z]{3}$/.test(row.currency) ||
       typeof row.amount!=="number" || !Number.isFinite(row.amount) ||
       typeof row.amount_czk!=="number" || !Number.isFinite(row.amount_czk)){
      invalid++;
      continue;
    }
    const normalized=normalizeCurrencyAmount(row.amount,row.currency);
    const list=byDay.get(date) ?? [];
    list.push({currency:normalized.currency,amount:normalized.amount,recordedCzk:row.amount_czk});
    byDay.set(date,list);
  }
  const balances=new Map<string,number>();
  const series=new Map<string,Balance>();
  const failedYears=new Set<string>();
  for(const day of days){
    const movements=byDay.get(day) ?? [];
    const currencies=new Set(balances.keys());
    for(const {currency,amount} of movements){
      if(amount===0)continue;
      currencies.add(currency);
      const balance=(balances.get(currency) ?? 0)+amount;
      if(!Number.isFinite(balance))throw new Error("Non-finite Trading 212 cash balance");
      if(Math.abs(balance)<1e-10)balances.delete(currency);
      else balances.set(currency,balance);
    }
    const year=day.slice(0,4);
    let rates:Rates={};
    if((currencies.size>1 || (currencies.size===1 && !currencies.has("CZK"))) && !failedYears.has(year)){
      try{rates=await ratesFor(day);}catch{failedYears.add(year);}
    }
    const fixings:Rates={};
    const missing:string[]=[],negative:string[]=[];
    let fallback:Row|undefined;
    let cashCzk=0;
    for(const code of currencies){
      let rate:unknown=code==="CZK" ? 1 : rates[code];
      if(typeof rate!=="number" || !Number.isFinite(rate) || rate<=0){
        fallback??=previous(day);
        rate=fallback[code];
      }
      const amount=balances.get(code) ?? 0;
      if(amount < -1e-8)negative.push(code);
      if(typeof rate!=="number" || !Number.isFinite(rate) || rate<=0 || !Number.isFinite(amount*rate)){
        if(amount!==0)missing.push(code);
        continue;
      }
      fixings[code]=rate;
      cashCzk+=amount*rate;
    }
    // A conflicting transaction-day conversion must not disappear just
    // because the current end balance happens to match.
    for(const {currency,amount,recordedCzk} of movements){
      const rate=fixings[currency];
      if(amount===0 ? recordedCzk!==0 : rate!==undefined && Math.abs(amount*rate-recordedCzk)>0.0100001)mismatches++;
    }
    if(!Number.isFinite(cashCzk))throw new Error("Non-finite Trading 212 cash total");
    series.set(day,{cashCzk,units:Object.fromEntries(balances),fixings,missing,negative});
  }
  return {series,invalid,mismatches};
}
