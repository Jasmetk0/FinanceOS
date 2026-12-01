import type {DividendInstrumentEvidence} from "../server/dividend-instrument-evidence.ts";
export function groupDividendInstruments(rows:readonly DividendInstrumentEvidence[],provider:string|null){
 const groups=new Map<string|null,{assetId:string|null;symbol:string|null;name:string|null;knownCzk:number;knownCount:number;missingCount:number;latestDate:string;providers:Set<string>}>();
 for(const row of rows){
   if(provider!==null&&row.provider!==provider)continue;
   const group=groups.get(row.assetId)??{assetId:row.assetId,symbol:row.symbol,name:row.name,knownCzk:0,knownCount:0,missingCount:0,latestDate:row.latestDate,providers:new Set<string>()};
   group.knownCzk+=row.knownCzk;group.knownCount+=row.knownCount;group.missingCount+=row.missingCount;
   if(row.latestDate>group.latestDate)group.latestDate=row.latestDate;
   group.providers.add(row.provider);groups.set(row.assetId,group);
 }
 return [...groups.values()].map(g=>({...g,providers:[...g.providers].sort(),valueCzk:g.knownCount>0&&Number.isFinite(g.knownCzk)?g.knownCzk:null}))
 .sort((a,b)=>{
   if(a.assetId===null)return b.assetId===null?0:1;
   if(b.assetId===null)return -1;
   if(a.valueCzk===null&&b.valueCzk!==null)return 1;
   if(b.valueCzk===null&&a.valueCzk!==null)return -1;
   return (b.valueCzk??0)-(a.valueCzk??0)||(a.assetId<b.assetId?-1:a.assetId>b.assetId?1:0);
 });
}
