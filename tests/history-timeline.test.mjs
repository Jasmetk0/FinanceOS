import test from "node:test";
import assert from "node:assert/strict";
import {buildDailyContributionLedger,indexHistoryAccounts,historyProviderCoverage} from "../lib/shared/history-timeline.ts";
function originalLedger(flows,gap){
 const byProvider=new Map(),points=[];let total=0;
 for(const flow of flows){
   if(flow.ownContributionDelta===0)continue;
   total+=flow.ownContributionDelta;
   byProvider.set(flow.provider,(byProvider.get(flow.provider)??0)+flow.ownContributionDelta);
   const p={date:flow.date,totalCzk:total,providers:Object.fromEntries(byProvider),performanceComplete:!gap||flow.date<gap};
   if(points.at(-1)?.date===flow.date)points[points.length-1]=p;else points.push(p);
 }
 return points;
}
test("daily ledger is byte-identical to prior algorithm even for signed corrections and floating-point edge cases",()=>{
 const flows=[];
 for(let i=0;i<50000;i++)flows.push({date:"2026-"+String(1+Math.floor(i/5000)).padStart(2,"0")+"-01",provider:["trading212","kraken","investown","__proto__"][i%4],ownContributionDelta:[1e16,0.1,-1e16,0,-0.5,50][i%6]});
 for(const gap of [null,"2026-03-01","2026-01-01"]){
   assert.equal(JSON.stringify(buildDailyContributionLedger(flows,gap)),JSON.stringify(originalLedger(flows,gap)));
 }
 assert.deepEqual(buildDailyContributionLedger([],null),[]);
 assert.deepEqual(buildDailyContributionLedger([{date:"2026-01-01",provider:"x",ownContributionDelta:0}],null),[]);
});
function originalCoverage(accounts,provider,date,latest,candidate){
 const active=accounts.filter(a=>a.provider===provider&&a.startDate!==null&&a.startDate<=date);
 const covered=map=>active.length>0&&active.every(a=>map.has(a.accountId)&&(a.valueThroughDate===null||date<=a.valueThroughDate));
 return {providerShouldExist:active.length>0,providerComplete:covered(latest),candidateCovered:covered(candidate)};
}
test("indexed coverage exactly preserves inactive, stale, partial and recovered accounts",()=>{
 const accounts=Array.from({length:120},(_,i)=>({accountId:String(i),provider:"p"+i%6,startDate:i%11===0?null:"2026-01-"+String(1+i%25).padStart(2,"0"),valueThroughDate:i%5===0?null:"2026-02-"+String(1+i%20).padStart(2,"0")}));
 const groups=indexHistoryAccounts(accounts);
 for(let d=0;d<60;d++){
   const date=new Date(Date.UTC(2026,0,d+1)).toISOString().slice(0,10);
   const candidate=new Map(accounts.filter((a,i)=>(i+d)%4!==0).map(a=>[a.accountId,0]));
   const latest=new Map([...candidate].filter(([id])=>(Number(id)+d)%7!==0));
   for(const provider of ["p0","p1","p2","p3","p4","p5","missing"]){
     assert.deepEqual(historyProviderCoverage(groups.get(provider)??[],date,latest,candidate),originalCoverage(accounts,provider,date,latest,candidate));
   }
 }
});
test("partial candidate stays distinct from a missing account, zero valuation is present",()=>{
 const accounts=[{accountId:"a",provider:"p",startDate:"2026-01-01",valueThroughDate:null}];
 const no=new Map(),zero=new Map([["a",0]]);
 assert.deepEqual(historyProviderCoverage(accounts,"2026-01-01",no,zero),{providerShouldExist:true,providerComplete:false,candidateCovered:true});
 assert.deepEqual(historyProviderCoverage(accounts,"2026-01-01",zero,zero),{providerShouldExist:true,providerComplete:true,candidateCovered:true});
});
