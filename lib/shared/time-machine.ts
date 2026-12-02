/** Read-only evidence viewer. Never infer a valuation from another date. */
export type TimeMachinePoint={date:string;total:{valueCzk:number|null;estimatedValueCzk?:number|null;profitCzk:number|null;returnPct:number|null};coverage:{complete:boolean;performanceComplete?:boolean;knownProviders:string[];missingProviders:string[]}};
export type TimeMachineFlow={date:string;totalCzk:number;performanceComplete:boolean};
export type TimeMachineReconstruction={date:string;valueCzk:number|null;pricedAssets:number;exactPricedAssets?:number;carriedPricedAssets?:number;unpricedAssets?:number};
export function validCalendarDate(value:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(value+"T00:00:00.000Z");
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
function finite(value:unknown):number|null{return typeof value==="number"&&Number.isFinite(value)?value:null;}
export function selectTimeMachineEvidence(date:string,asOf:string,points:readonly TimeMachinePoint[],flows:readonly TimeMachineFlow[],reconstruction:readonly TimeMachineReconstruction[]){
 if(!validCalendarDate(date)||!validCalendarDate(asOf)||date>asOf)return null;
 const point=points.find(p=>p.date===date);
 // Flows are cumulative known external contributions; carry only a prior
 // recorded ledger total, never a future value or an inferred zero.
 let flow:TimeMachineFlow|undefined;
 for(const row of flows)if(row.date<=date&&validCalendarDate(row.date)&&(!flow||row.date>flow.date))flow=row;
 const reconstructed=reconstruction.find(p=>p.date===date);
 const covered=point?.coverage.complete===true&&finite(point.total.valueCzk)!==null;
 const performance=covered&&point?.coverage.performanceComplete===true;
 return {
  date,
  valueCzk:covered?finite(point?.total.valueCzk):null,
  estimateCzk:!covered?finite(point?.total.estimatedValueCzk):null,
  profitCzk:performance?finite(point?.total.profitCzk):null,
  returnPct:performance?finite(point?.total.returnPct):null,
  knownProviders:point?.coverage.knownProviders??[],
  missingProviders:point?.coverage.missingProviders??[],
  hasChartPoint:Boolean(point),
  contributionsCzk:finite(flow?.totalCzk),
  contributionsThrough:flow?.date??null,
  performanceComplete:point?.coverage.performanceComplete===true,
  reconstructionCzk:reconstructed&&reconstructed.pricedAssets>0?finite(reconstructed.valueCzk):null,
  pricedAssets:reconstructed?.pricedAssets??null,
  exactPricedAssets:reconstructed?.exactPricedAssets??null,
  carriedPricedAssets:reconstructed?.carriedPricedAssets??null,
  unpricedAssets:reconstructed?.unpricedAssets??null,
 };
}
export function latestEvidenceDate(asOf:string,series:readonly (readonly {date:string}[])[]){
 let latest:string|null=null;
 for(const rows of series)for(const row of rows)
   if(validCalendarDate(row.date)&&row.date<=asOf&&(!latest||row.date>latest))latest=row.date;
 return latest??asOf;
}

type TimeMachineEvidence=NonNullable<ReturnType<typeof selectTimeMachineEvidence>>;
function difference(start:number|null,end:number|null){
 return start===null||end===null?null:finite(end-start);
}
/** Compare only reported endpoint metrics, not market returns over the interval.
 * A different set of known providers is a coverage change, not investment gain. */
export function compareTimeMachineEvidence(start:TimeMachineEvidence|null,end:TimeMachineEvidence|null){
 if(!start||!end||start.date>end.date)return null;
 const sameProviders=start.knownProviders.length>0&&
  JSON.stringify([...new Set(start.knownProviders)].sort())===JSON.stringify([...new Set(end.knownProviders)].sort());
 const sameCoverage=sameProviders&&start.valueCzk!==null&&end.valueCzk!==null;
 const valueChangeCzk=sameCoverage?difference(start.valueCzk,end.valueCzk):null;
 const valueChangePct=valueChangeCzk!==null&&start.valueCzk!==null&&start.valueCzk>0
   ?finite(valueChangeCzk/start.valueCzk*100):null;
 return {
  startDate:start.date,endDate:end.date,
  sameProviderCoverage:sameCoverage,
  valueChangeCzk,valueChangePct,
  contributionsChangeCzk:difference(start.contributionsCzk,end.contributionsCzk),
  profitChangeCzk:sameCoverage&&start.performanceComplete&&end.performanceComplete?difference(start.profitCzk,end.profitCzk):null,
  returnChangePoints:sameCoverage&&start.performanceComplete&&end.performanceComplete?difference(start.returnPct,end.returnPct):null,
 };
}
