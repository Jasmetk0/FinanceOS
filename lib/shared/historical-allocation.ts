export type HistoricalAllocationInput={assetId:string;symbol:string;assetClass:string;estimatedValueCzk:number|null};
export type HistoricalAllocationSlice={id:string;label:string;valueCzk:number;count:number;share:number};
export function buildHistoricalAllocation(rows:readonly HistoricalAllocationInput[]){
 // Identity is exact, never ticker. Invalid/duplicate identity fails closed
 // instead of double counting a source row.
 const seen=new Set<string>();
 const valid:HistoricalAllocationInput[]=[];
 for(const row of rows){
   if(!row.assetId||seen.has(row.assetId))return null;
   seen.add(row.assetId);
   if(typeof row.estimatedValueCzk==="number"&&Number.isFinite(row.estimatedValueCzk)&&row.estimatedValueCzk>0)valid.push(row);
 }
 const total=valid.reduce((sum,row)=>sum+row.estimatedValueCzk!,0);
 if(!Number.isFinite(total)||total<=0)return null;
 const groups=new Map<string,{valueCzk:number;count:number}>();
 const symbols=new Map<string,number>();
 for(const row of valid){
   symbols.set(row.symbol,(symbols.get(row.symbol)??0)+1);
   const group=groups.get(row.assetClass)??{valueCzk:0,count:0};
   group.valueCzk+=row.estimatedValueCzk!;group.count++;groups.set(row.assetClass,group);
 }
 const slice=(id:string,label:string,valueCzk:number,count:number):HistoricalAllocationSlice=>({id,label,valueCzk,count,share:valueCzk/total});
 const ordered=(a:HistoricalAllocationSlice,b:HistoricalAllocationSlice)=>b.valueCzk-a.valueCzk||(a.id<b.id?-1:a.id>b.id?1:0);
 const classes=[...groups].map(([id,g])=>slice("class:"+id,id,g.valueCzk,g.count)).sort(ordered);
 const positions=valid.map(row=>slice("asset:"+row.assetId,(symbols.get(row.symbol)??0)>1?row.symbol+" · "+row.assetId:row.symbol,row.estimatedValueCzk!,1)).sort(ordered);
 // Bound the chart only, not the underlying calculation.
 const tail=positions.slice(8);
 const compact=tail.length?[...positions.slice(0,8),slice("remaining","Další oceněné instrumenty",tail.reduce((sum,row)=>sum+row.valueCzk,0),tail.length)]:positions;
 return {totalCzk:total,valuedCount:valid.length,excludedCount:rows.length-valid.length,evidenceCount:rows.length,classes,positions:compact};
}
