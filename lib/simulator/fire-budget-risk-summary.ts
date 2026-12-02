import type {RetirementRiskResult} from "./risk.ts";

/** Compare marginal statistics, not individual paired outcomes or confidence
 * intervals for the difference. Input order is baseline, planned, funded. */
export function summarizeFireBudgetRisk(results:readonly RetirementRiskResult[],retirementYear:number){
 if(results.length!==3||!Number.isInteger(retirementYear)||retirementYear<0||
    results.some(r=>r.trials!==results[0].trials||r.points.length!==results[0].points.length||
    !r.points[retirementYear]||r.points.some((p,i)=>p.year!==i)))
   throw new RangeError("Výsledky neodpovídají společnému horizontu FIRE.");
 const labels=["Původní FIRE","Plánované DCA","DCA s rozpočtem"] as const;
 const rows=results.map((r,i)=>{
   const p=r.points[retirementYear];
   return {label:labels[i],capitalPct:r.retirementGoalHitPct,fundingPct:r.incomeFundedPct,jointPct:r.jointSuccessPct,
      medianCzk:p.medianRealCzk,p10Czk:p.p10RealCzk,p90Czk:p.p90RealCzk,
      finalMedianCzk:r.medianFinalRealCzk,p90ShortfallCzk:r.p90RealShortfallCzk};
 });
 const delta=(a:typeof rows[number],b:typeof rows[number])=>({
   capitalPp:a.capitalPct-b.capitalPct,fundingPp:a.fundingPct-b.fundingPct,jointPp:a.jointPct-b.jointPct,
   medianCzk:a.medianCzk-b.medianCzk,p10Czk:a.p10Czk-b.p10Czk,
   finalMedianCzk:a.finalMedianCzk-b.finalMedianCzk,p90ShortfallCzk:a.p90ShortfallCzk-b.p90ShortfallCzk
 });
 return {rows,plannedVsBaseline:delta(rows[1],rows[0]),fundedVsBaseline:delta(rows[2],rows[0]),fundedVsPlanned:delta(rows[2],rows[1])};
}
