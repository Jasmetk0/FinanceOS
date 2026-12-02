import {historicalPriceColumnIndices,type HistoricalPriceCsv} from "./historical-price-csv.ts";
import {parseHistoricalPriceCsvDate} from "./historical-price-date.ts";
import {normalizeHistoricalPriceCurrency,parseHistoricalPriceCsvClose,prepareHistoricalPriceRows,type PriceDecimalSeparator} from "./historical-price-import.ts";

export function previewHistoricalPriceImport(csv:HistoricalPriceCsv,settings:{
 dateColumn:string;closeColumn:string;currencyColumn:string;decimalSeparator:PriceDecimalSeparator;defaultCurrency:string;
}){
 const columns=historicalPriceColumnIndices(csv.headers,settings.dateColumn,settings.closeColumn,settings.currencyColumn);
 if(!columns)throw new Error("Datum, cena a volitelná měna musí být odlišné existující sloupce.");
 const fallback=normalizeHistoricalPriceCurrency(settings.defaultCurrency);
 if(!fallback)throw new Error("Neplatná výchozí měna.");
 const rows:{date:string;close:number;currency:string}[]=[];
 const invalidExamples:{record:number;reasons:string[]}[]=[];
 let invalid=0,invalidDates=0,invalidPrices=0,invalidCurrencies=0;
 csv.rows.forEach((row,index)=>{
  const date=parseHistoricalPriceCsvDate(row[columns.dateIndex]);
  const close=parseHistoricalPriceCsvClose(row[columns.closeIndex],settings.decimalSeparator);
  const currency=columns.currencyIndex<0||!row[columns.currencyIndex]
   ?fallback:normalizeHistoricalPriceCurrency(row[columns.currencyIndex]);
  const reasons:string[]=[];
  if(!date){invalidDates++;reasons.push("datum");}
  if(!Number.isFinite(close)||close<=0){invalidPrices++;reasons.push("cena");}
  if(!currency){invalidCurrencies++;reasons.push("měna");}
  if(!date||!Number.isFinite(close)||close<=0||!currency){
   invalid++;
   if(invalidExamples.length<10)invalidExamples.push({record:index+1,reasons});
   return;
  }
  rows.push({date,close,currency});
 });
 // Same validation and conflict policy as the server. No I/O.
 const prepared=prepareHistoricalPriceRows(rows,fallback);
 const sorted=[...prepared.rows].sort((a,b)=>a.priceDate.localeCompare(b.priceDate));
 return {
  rows,defaultCurrency:fallback,total:csv.rows.length,invalid,invalidDates,invalidPrices,invalidCurrencies,invalidExamples,
  unique:sorted.length,duplicates:prepared.duplicates,
  firstDate:sorted[0]?.priceDate??null,lastDate:sorted.at(-1)?.priceDate??null,
  currencies:[...new Set(sorted.map(row=>row.currency))].sort(),
  sample:sorted.slice(0,5),
 };
}
