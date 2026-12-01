type Pair=Record<string,unknown>;
export type PairResolution={status:"resolved";baseRaw:string;quoteRaw:string;metadata:Pair}|{status:"missing"|"ambiguous"|"invalid"};
function assetCode(value:unknown):value is string{return typeof value==="string"&&/^[A-Z0-9][A-Z0-9.]{0,31}$/.test(value);}
export function createKrakenPairResolver(pairs:Record<string,Pair>){
 const aliases=new Map<string,Set<string>>();
 for(const [key,pair] of Object.entries(pairs)){
   if(!pair||typeof pair!=="object"||Array.isArray(pair))continue;
   for(const alias of [key,pair.altname,pair.wsname]){
     if(typeof alias!=="string"||!alias||alias.trim()!==alias)continue;
     const keys=aliases.get(alias)??new Set<string>();keys.add(key);aliases.set(alias,keys);
   }
 }
 return (key:unknown):PairResolution=>{
   if(typeof key!=="string")return {status:"missing"};
   const matches=aliases.get(key);
   if(!matches)return {status:"missing"};
   if(matches.size!==1)return {status:"ambiguous"};
   const meta=pairs[[...matches][0]];
   if(!assetCode(meta.base)||!assetCode(meta.quote)||meta.base===meta.quote)return {status:"invalid"};
   return {status:"resolved",baseRaw:meta.base,quoteRaw:meta.quote,metadata:meta};
 };
}
export function normalizeKrakenAssetCode(raw:string){
 const base=raw.split(".")[0].toUpperCase();
 const legacy:Record<string,string>={XXBT:"BTC",XBT:"BTC",XETH:"ETH",XLTC:"LTC",XXRP:"XRP",XXLM:"XLM",XXMR:"XMR",XETC:"ETC",XXDG:"DOGE",XREP:"REP",XZEC:"ZEC",ZEUR:"EUR",ZUSD:"USD",ZGBP:"GBP",ZJPY:"JPY",ZCHF:"CHF",ZCAD:"CAD",ZAUD:"AUD"};
 return legacy[base]??base;
}
