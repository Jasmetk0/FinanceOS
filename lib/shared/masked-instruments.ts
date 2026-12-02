export type MaskedInstrument={assetId:string;symbol:string;name:string;assetClass:string};

/** Explicit projection: no balances, quantities, provider/account names,
 * weights or P/L, and no ordering derived from financial values. */
export function buildMaskedInstrumentDirectory(rows:readonly MaskedInstrument[]):MaskedInstrument[]{
 const unique=new Map<string,MaskedInstrument>();
 for(const {assetId,symbol,name,assetClass} of rows){
   if(!assetId)continue;
   const candidate={assetId,symbol,name,assetClass};
   const existing=unique.get(assetId);
   if(!existing||compareMaskedInstruments(candidate,existing)<0)unique.set(assetId,candidate);
 }
 return [...unique.values()].sort(compareMaskedInstruments);
}
function compareMaskedInstruments(a:MaskedInstrument,b:MaskedInstrument){
 return a.symbol.localeCompare(b.symbol,"cs")||a.name.localeCompare(b.name,"cs")||
  a.assetClass.localeCompare(b.assetClass,"cs")||(a.assetId<b.assetId?-1:a.assetId>b.assetId?1:0);
}
export function filterMaskedInstruments(rows:readonly MaskedInstrument[],query:string,assetClass:string){
 const needle=query.trim().toLocaleLowerCase("cs-CZ");
 return rows.filter(row=>(assetClass==="all"||row.assetClass===assetClass)&&
  (!needle||[row.symbol,row.name].some(value=>value.toLocaleLowerCase("cs-CZ").includes(needle))));
}
