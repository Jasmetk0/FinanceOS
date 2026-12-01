import {normalizeDcaPhases,summarizeDcaPlans,type DcaPhase} from "./dca-calendar.ts";
import {summarizeSavingsGoals,type SavingsGoalLibrary} from "./savings-goal-library.ts";

/** Twelve following full UTC calendar months (bounded by 2200).
 * A DCA payment and a goal deposit are assumed to be separate commitments.
 * FIRE and target-allocation budgets are not additional cash flows here. */
export function summarizeCombinedPlan(phases:readonly DcaPhase[],library:SavingsGoalLibrary,asOf:string,budgetCzk:number|null=null){
 const goals=summarizeSavingsGoals(library,asOf,budgetCzk);
 if(!goals)return null;
 const normalized=normalizeDcaPhases(phases);
 if(normalized.length!==phases.length)return null;
 const cents=(n:number)=>Math.round(n*100);
 const budget=budgetCzk===null?null:cents(budgetCzk);
 const years=new Map<number,ReturnType<typeof summarizeDcaPlans>>();
 const rows=goals.months.map(g=>{
   const year=Number(g.date.slice(0,4)),month=Number(g.date.slice(5,7))-1;
   let dca=years.get(year);
   if(!dca){dca=summarizeDcaPlans(normalized,year,asOf,[]);years.set(year,dca);}
   const dcaCents=cents(dca.monthly[month].plannedCzk),goalCents=cents(g.plannedCzk);
   const total=dcaCents+goalCents;
   return {month:g.date.slice(0,7),dcaCzk:dcaCents/100,goalsCzk:goalCents/100,totalCzk:total/100,
     budgetRemainingCzk:budget===null?null:(budget-total)/100};
 });
 return {rows,dcaCzk:rows.reduce((s,r)=>s+cents(r.dcaCzk),0)/100,
   goalsCzk:rows.reduce((s,r)=>s+cents(r.goalsCzk),0)/100,
   totalCzk:rows.reduce((s,r)=>s+cents(r.totalCzk),0)/100,
   overBudgetMonths:rows.filter(r=>r.budgetRemainingCzk!==null&&r.budgetRemainingCzk<0).length,
   peakMonthlyCzk:Math.max(0,...rows.map(r=>r.totalCzk))};
}
