/** Ordered daily ledger: only materialize the provider map at a date boundary.
 * Do not group or reorder the arithmetic, including signed corrections. */
export function buildDailyContributionLedger(
 flows:readonly {date:string;provider:string;ownContributionDelta:number}[],
 firstPerformanceGap:string|null,
){
 const byProvider=new Map<string,number>();
 const points:Array<{date:string;totalCzk:number;providers:Record<string,number>;performanceComplete:boolean}>=[];
 let total=0, pendingDate:string|null=null;
 const flush=()=>{
   if(pendingDate!==null)points.push({date:pendingDate,totalCzk:total,providers:Object.fromEntries(byProvider),
     performanceComplete:!firstPerformanceGap||pendingDate<firstPerformanceGap});
 };
 for(const flow of flows){
   if(flow.ownContributionDelta===0)continue;
   if(pendingDate!==flow.date){flush();pendingDate=flow.date;}
   total+=flow.ownContributionDelta;
   byProvider.set(flow.provider,(byProvider.get(flow.provider)??0)+flow.ownContributionDelta);
 }
 flush();
 return points;
}

export type HistoryAccountActivity={accountId:string;provider:string;startDate:string|null;valueThroughDate:string|null};

export function indexHistoryAccounts(accounts:readonly HistoryAccountActivity[]){
 const groups=new Map<string,HistoryAccountActivity[]>();
 for(const account of accounts){
   if(account.startDate===null)continue;
   let group=groups.get(account.provider);
   if(!group){group=[];groups.set(account.provider,group);}
   group.push(account);
 }
 return groups;
}

/** Verified and provisional coverage are intentionally independent. */
export function historyProviderCoverage(
 accounts:readonly HistoryAccountActivity[],
 date:string,
 latest:ReadonlyMap<string,unknown>,
 candidate:ReadonlyMap<string,unknown>,
){
 let active=false,verified=true,provisional=true;
 for(const account of accounts){
   if(account.startDate===null||account.startDate>date)continue;
   active=true;
   if(account.valueThroughDate!==null&&date>account.valueThroughDate){
     verified=false;provisional=false;break;
   }
   if(!latest.has(account.accountId))verified=false;
   if(!candidate.has(account.accountId))provisional=false;
   if(!verified&&!provisional)break;
 }
 return {providerShouldExist:active,providerComplete:active&&verified,candidateCovered:active&&provisional};
}
