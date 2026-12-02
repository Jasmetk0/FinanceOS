import type {calculateDietzReport} from "./portfolio-dietz.ts";
type Report=ReturnType<typeof calculateDietzReport>;
const DAY=86400000;
// Relative tolerance only compensates floating-point compounding noise.
const reached=(value:number,target:number)=>value>=target||target-value<=Math.abs(target)*1e-12;
/** Drawdowns on the linked Dietz wealth index, never on nominal account
 * balances. Withhold the entire series when the source chain is invalid. */
export function portfolioDrawdown(report:Report){
 if(report.linkedPct===null||report.linkedPoints.length<2)return null;
 const rows=report.linkedPoints;
 let high=100,peakDate=rows[0].date,maxDrawdownPct=0;
 let worstPeak:string|null=null,trough:string|null=null,recovery:string|null=null,worstLevel=100;
 let longestUnderwaterDays=0,underwaterStart:string|null=null;
 const points=rows.map((row,i)=>{
   const date=Date.parse(row.date+"T00:00:00Z");
   if(!Number.isFinite(date)||!Number.isFinite(row.level)||row.level<0||
      (i>0&&row.date<=rows[i-1].date)||(i===0&&row.level!==100))throw new RangeError("Neplatný index řetězeného výnosu.");
   if(trough&&recovery===null&&reached(row.level,worstLevel))recovery=row.date;
   if(reached(row.level,high)){
     if(underwaterStart)longestUnderwaterDays=Math.max(longestUnderwaterDays,(date-Date.parse(underwaterStart))/DAY);
     high=Math.max(high,row.level);peakDate=row.date;underwaterStart=null;
   }else if(!underwaterStart)underwaterStart=peakDate;
   const pct=reached(row.level,high)?0:(row.level/high-1)*100;
   if(pct<maxDrawdownPct){
     maxDrawdownPct=pct;worstPeak=peakDate;trough=row.date;worstLevel=high;recovery=null;
   }
   if(underwaterStart)longestUnderwaterDays=Math.max(longestUnderwaterDays,(date-Date.parse(underwaterStart))/DAY);
   return {...row,pct};
 });
 const last=points[points.length-1];
 return {points,maxDrawdownPct,currentDrawdownPct:last.pct,peakDate:worstPeak,troughDate:trough,
   recoveryDate:recovery,recoveryDays:recovery&&worstPeak?(Date.parse(recovery)-Date.parse(worstPeak))/DAY:null,
   longestUnderwaterDays,underwaterDays:underwaterStart?(Date.parse(last.date)-Date.parse(underwaterStart))/DAY:0};
}
