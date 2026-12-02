import {normalizeDcaPhases,dcaCalendar,type DcaPhase,type DcaEvidence,DCA_MAX_PROJECTION_CENTS} from "./dca-calendar.ts";
import type {LocalAnalysisPeriod} from "./local-analysis-period.ts";
import {tradeActivityScope} from "./trade-activity.ts";
const cents=(n:number)=>{
 const c=Math.round(n*100);
 if(!Number.isFinite(n)||n<0||!Number.isSafeInteger(c)||c>DCA_MAX_PROJECTION_CENTS)throw new RangeError("Invalid DCA comparison amount");
 return c;
};
const sum=(values:number[])=>{
 const total=values.reduce((a,b)=>a+b,0);
 if(!Number.isSafeInteger(total)||total>DCA_MAX_PROJECTION_CENTS)throw new RangeError("Invalid DCA comparison total");
 return total;
};
/** Compare known monthly buys with the currently saved plan, not actual DCA
 * execution. No cross-instrument or cross-month substitution. */
export function compareRecordedDca(phases:readonly DcaPhase[],evidence:DcaEvidence,period:LocalAnalysisPeriod){
 const scope=tradeActivityScope(evidence.asOf.slice(0,7),period);
 const normalized=normalizeDcaPhases(phases);
 const ids=[...new Set(normalized.map(p=>p.assetId))];
 const years=[...new Set([Number(scope.from.slice(0,4)),Number(scope.recentTo.slice(0,4)),Number(scope.split.slice(0,4))])];
 const rows=ids.flatMap(assetId=>{
   const selected=normalized.filter(p=>p.assetId===assetId);
   const purchases=evidence.months.filter(p=>p.assetId===assetId&&p.month>=scope.from&&p.month<scope.until);
   const seen=new Set<string>();
   for(const p of purchases){
     if(seen.has(p.month)||!Number.isSafeInteger(p.buyCount)||p.buyCount<1||!Number.isSafeInteger(p.unpricedCount)||p.unpricedCount<0||p.unpricedCount>p.buyCount||
       !Number.isFinite(p.knownCzk)||p.knownCzk<0||(p.buyCount===p.unpricedCount?p.knownCzk!==0:p.knownCzk<=0))throw new RangeError("Invalid DCA purchase evidence");
     seen.add(p.month);
   }
   return years.flatMap(year=>dcaCalendar(selected,assetId,year,evidence.asOf,purchases))
    .filter(r=>r.month>=scope.from&&r.month<scope.until&&r.dueCzk>0).map(r=>{
      const due=cents(r.dueCzk),coveredYear=Number(r.month.slice(0,4))>=evidence.firstYear;
      const known=coveredYear&&r.recordedCzk!==null?cents(r.recordedCzk):null;
      return {assetId,label:selected[selected.length-1].label,month:r.month,due,known,
        matched:known===null?null:Math.min(due,known),unpricedCount:r.unpricedCount,coveredYear};
    });
 });
 function summarize(recent:boolean){
   const selected=rows.filter(r=>recent?r.month>=scope.split:r.month<scope.split);
   const due=sum(selected.map(r=>r.due)),matched=sum(selected.map(r=>r.matched??0)),known=sum(selected.map(r=>r.known??0));
   return {dueCzk:due/100,knownCzk:selected.some(r=>r.known!==null)?known/100:null,
      matchedCzk:selected.some(r=>r.matched!==null)?matched/100:null,
      evidencedPlanPct:due>0&&selected.some(r=>r.matched!==null)?matched/due*100:null,
      assetMonths:selected.length,missingAssetMonths:selected.filter(r=>r.known===null).length,
      partiallyPricedAssetMonths:selected.filter(r=>r.known!==null&&r.unpricedCount>0).length,
      outsideHistoryAssetMonths:selected.filter(r=>!r.coveredYear).length};
 }
 return {scope,previous:summarize(false),recent:summarize(true),rows:rows.sort((a,b)=>a.month.localeCompare(b.month)||a.assetId.localeCompare(b.assetId)).map(r=>({
    assetId:r.assetId,label:r.label,month:r.month,dueCzk:r.due/100,knownCzk:r.known===null?null:r.known/100,
    matchedCzk:r.matched===null?null:r.matched/100,unpricedCount:r.unpricedCount,coveredYear:r.coveredYear}))};
}
