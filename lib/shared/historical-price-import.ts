import {parseHistoricalPriceDate} from "./historical-price-date.ts";

export type PriceDecimalSeparator = "." | ",";

/** The user explicitly selects the decimal separator. No grouping, symbols,
 * percentages, scientific notation or stripping arbitrary characters. */
export function parseHistoricalPriceCsvClose(value:unknown,separator:PriceDecimalSeparator):number {
  if(typeof value!=="string"||(separator!=="."&&separator!==","))return NaN;
  const input=value.trim();
  const valid=separator==="."?/^\d+(?:\.\d+)?$/:/^\d+(?:,\d+)?$/;
  if(!valid.test(input))return NaN;
  const close=Number(separator===","?input.replace(",","."):input);
  return Number.isFinite(close)&&close>0?close:NaN;
}

/** Preserve the explicitly cased GBp quotation unit (pence), rather than
 * uppercasing it into pounds. Unknown syntactically valid codes may lack FX. */
export function normalizeHistoricalPriceCurrency(value:unknown):string|null {
  if(typeof value!=="string")return null;
  const raw=value.trim();
  if(raw==="GBp")return "GBX";
  return /^[A-Za-z]{3}$/.test(raw)?raw.toUpperCase():null;
}

export function prepareHistoricalPriceRows(rows:readonly unknown[],defaultCurrency:unknown){
  const fallback=normalizeHistoricalPriceCurrency(defaultCurrency);
  if(!fallback)throw new Error("Invalid default price currency.");
  const byDay=new Map<string,{priceDate:string;close:number;currency:string}>();
  let skipped=0,duplicates=0;
  for(const entry of rows){
    if(!entry||typeof entry!=="object"||Array.isArray(entry)){skipped++;continue;}
    const row=entry as Record<string,unknown>;
    const priceDate=parseHistoricalPriceDate(row.date);
    const close=row.close;
    const currency=row.currency===undefined||row.currency===null||row.currency===""?fallback:normalizeHistoricalPriceCurrency(row.currency);
    if(priceDate===null||typeof close!=="number"||!Number.isFinite(close)||close<=0||currency===null){
      skipped++;continue;
    }
    const previous=byDay.get(priceDate);
    if(previous){
      if(previous.close!==close||previous.currency!==currency)throw new Error("Conflicting historical prices for "+priceDate+".");
      duplicates++;skipped++;continue;
    }
    byDay.set(priceDate,{priceDate,close,currency});
  }
  return {rows:[...byDay.values()],skipped,duplicates};
}
