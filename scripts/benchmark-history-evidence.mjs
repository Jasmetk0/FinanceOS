import {createHash} from "node:crypto";
const digest=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const legacyHeaders=["Asset","Provider","Prices","Coverage","Missing CZK"];
const currentHeaders=["Instrument","Platforma","Počet cen","Cenové období","Bez přepočtu do CZK","Evidence množství"];

/** Compare the shared evidence contract, not unrelated presentation additions.
 * Only these two explicitly known schemas are accepted. The synthetic fixture
 * contains no uncertain trades, so every new status must independently agree. */
export function historyBenchmarkEvidence({line,axes,headers,rows,expectedCurrent=false}){
 const legacy=JSON.stringify(headers)===JSON.stringify(legacyHeaders);
 const current=JSON.stringify(headers)===JSON.stringify(currentHeaders);
 if(!legacy&&!current||expectedCurrent&&!current)throw Error("Unexpected priced-history coverage schema");
 if(!line||!line.includes("L")||axes.length<5||!rows.length)throw Error("Synthetic history did not exercise priced reconstruction");
 const common=rows.map(row=>{
  if(row.length!==headers.length)throw Error("Unexpected priced-history row width");
  if(current&&row[5].trim()!=="Bez známé blokující chyby; úplnost nepotvrzena")
    throw Error("Unexpected quantity evidence in clean fixture: "+row[5]);
  return row.slice(0,5).map(cell=>cell.trim());
 });
 return {historyRenderDigest:digest({line,axes,coverage:common}),historyPathDigest:digest(line),historyAxesDigest:digest(axes),
   historyCoverageDigest:digest(common),historyPriceRows:rows.length,historyQuantityEvidence:current};
}
export function assertHistoryBenchmarkParity(before,after,profile){
 const valid=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
 if(!before||!after||typeof before.historyQuantityEvidence!=="boolean"||after.historyQuantityEvidence!==true||
    !Number.isInteger(before.historyPriceRows)||before.historyPriceRows<=0||before.historyPriceRows!==after.historyPriceRows)
   throw Error("Missing priced-history evidence contract for "+profile);
 for(const [key,label] of [["historyPathDigest","path"],["historyAxesDigest","axes"],["historyCoverageDigest","shared price coverage"],["historyRenderDigest","combined evidence"]]){
  if(!valid(before[key])||!valid(after[key])||before[key]!==after[key])
    throw Error("Rendered priced history "+label+" differs for "+profile+": "+before[key]+" vs "+after[key]);
 }
}
