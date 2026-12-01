import {normalizeDcaPhases,summarizeDcaPlans,type DcaPhase} from "./dca-calendar.ts";
import {summarizeSavingsGoals,parseSavingsGoals,type SavingsGoalLibrary} from "./savings-goal-library.ts";

/** Up to sixty following full UTC calendar months (bounded by 2200).
 * A DCA payment and a goal deposit are assumed to be separate commitments.
 * FIRE and target-allocation budgets are not additional cash flows here. */
export function summarizeCombinedPlan(phases:readonly DcaPhase[],library:SavingsGoalLibrary,asOf:string,budgetCzk:number|null=null,horizonMonths=12,annualBudgetGrowthPct=0){
 if(!Number.isFinite(annualBudgetGrowthPct)||annualBudgetGrowthPct< -50||annualBudgetGrowthPct>100)return null;
 const goals=summarizeSavingsGoals(library,asOf,budgetCzk,horizonMonths);
 if(!goals)return null;
 const normalized=normalizeDcaPhases(phases);
 if(normalized.length!==phases.length)return null;
 const cents=(n:number)=>Math.round(n*100);
 const budget=budgetCzk===null?null:cents(budgetCzk);
 const years=new Map<number,ReturnType<typeof summarizeDcaPlans>>();
 // The first twelve full months use the entered base budget; every
 // following twelve-month block compounds the hypothetical growth rate.
 const monthlyBudgets=goals.months.map((_,i)=>budget===null?null:Math.round(budget*Math.pow(1+annualBudgetGrowthPct/100,Math.floor(i/12))));
 if(monthlyBudgets.some(v=>v!==null&&(!Number.isSafeInteger(v)||v<0)))return null;
 const rows=goals.months.map((g,i)=>{
   const year=Number(g.date.slice(0,4)),month=Number(g.date.slice(5,7))-1;
   let dca=years.get(year);
   if(!dca){dca=summarizeDcaPlans(normalized,year,asOf,[]);years.set(year,dca);}
   const dcaCents=cents(dca.monthly[month].plannedCzk),goalCents=cents(g.plannedCzk);
   const total=dcaCents+goalCents;
   return {month:g.date.slice(0,7),dcaCzk:dcaCents/100,goalsCzk:goalCents/100,totalCzk:total/100,
     budgetRemainingCzk:monthlyBudgets[i]===null?null:(monthlyBudgets[i]-total)/100};
 });
 const dcaTotal=rows.reduce((s,r)=>s+cents(r.dcaCzk),0);
 const goalsTotal=rows.reduce((s,r)=>s+cents(r.goalsCzk),0);
 const totalBudget=monthlyBudgets.reduce<number>((s,v)=>s+(v??0),0);
 if(![dcaTotal,goalsTotal,dcaTotal+goalsTotal,totalBudget].every(Number.isSafeInteger)||rows.some(r=>!Number.isSafeInteger(cents(r.totalCzk))))return null;
 return {rows,monthlyBudgetCzk:monthlyBudgets.map(v=>v===null?null:v/100),totalBudgetCzk:budget===null?null:totalBudget/100,dcaCzk:dcaTotal/100,
   goalsCzk:goalsTotal/100,
   totalCzk:(dcaTotal+goalsTotal)/100,
   overBudgetMonths:rows.filter(r=>r.budgetRemainingCzk!==null&&r.budgetRemainingCzk<0).length,
   peakMonthlyCzk:Math.max(0,...rows.map(r=>r.totalCzk))};
}


export type CombinedFundingOrder="dca-first"|"goals-first";
/** Explicit counterfactual, not a recommendation or a saved plan change.
 * Separate monthly budgets, stable goal priority/deadline/ID ordering.
 * Neither strategy borrows from future months or exceeds commitments. */
export function simulateCombinedGoalBudget(phases:readonly DcaPhase[],library:SavingsGoalLibrary,asOf:string,budgetCzk:number,order:CombinedFundingOrder="dca-first",horizonMonths=12,annualBudgetGrowthPct=0){
 if(order!=="dca-first"&&order!=="goals-first")return null;
 const summary=summarizeCombinedPlan(phases,library,asOf,budgetCzk,horizonMonths,annualBudgetGrowthPct);
 if(!summary||!Number.isFinite(budgetCzk))return null;
 const cents=(n:number)=>Math.round(n*100);
 const rank={high:0,normal:1,low:2};
 const goals=parseSavingsGoals(JSON.stringify(library)).records
  .sort((a,b)=>rank[a.priority??"normal"]-rank[b.priority??"normal"]||a.deadline.localeCompare(b.deadline)||(a.id<b.id?-1:a.id>b.id?1:0))
  .map(goal=>({goal,remaining:Math.max(0,cents(goal.targetCzk)-cents(goal.reservedCzk)),allocated:0,first:0,
    completionDate:(cents(goal.reservedCzk)>=cents(goal.targetCzk)?asOf:null) as string|null}));
 const months=summary.rows.map((row,index)=>{
   const budget=cents(summary.monthlyBudgetCzk[index]??0);
   const planned=cents(row.dcaCzk);
   let dca=order==="dca-first"?Math.min(planned,budget):0;
   let available=budget-dca;
   const start=available;
   for(const state of goals){
     if(state.goal.deadline<row.month+"-01")continue;
     const allocation=Math.min(available,state.remaining,cents(state.goal.monthlyCzk));
     state.remaining-=allocation;state.allocated+=allocation;available-=allocation;
     if(state.remaining===0&&state.completionDate===null)state.completionDate=row.month+"-01";
     if(index===0)state.first=allocation;
   }
   const goalsFunded=start-available;
   if(order==="goals-first"){dca=Math.min(planned,available);available-=dca;}
   return {month:row.month,dcaPlannedCzk:planned/100,dcaFundedCzk:dca/100,dcaShortfallCzk:(planned-dca)/100,
     goalsFundedCzk:goalsFunded/100,unusedCzk:available/100};
 });
 const lastMonth=months.at(-1)?.month;
 // A deadline within the last simulated month is covered, including a
 // first-day deposit. Deadlines beyond this horizon remain undetermined.
 const goalRows=goals.map(s=>{
   const deadlineObserved=s.goal.deadline<=asOf||Boolean(lastMonth&&s.goal.deadline.slice(0,7)<=lastMonth);
   const alreadyCovered=cents(s.goal.reservedCzk)>=cents(s.goal.targetCzk);
   // Reserved balances are an as-of snapshot, not historical proof.
   const deadlineShortfallCzk=s.goal.deadline<asOf?null:deadlineObserved?s.remaining/100:null;
   const status=s.goal.deadline<asOf?(alreadyCovered?"overdue-covered":"overdue-unfunded"):
      s.completionDate!==null?"covered":deadlineObserved?"deadline-shortfall":"beyond-horizon";
   return {id:s.goal.id,name:s.goal.name,priority:s.goal.priority??"normal",deadline:s.goal.deadline,
    firstMonthCzk:s.first/100,totalAllocatedCzk:s.allocated/100,remainingCzk:s.remaining/100,
    completionDate:s.completionDate,deadlineShortfallCzk,status};
 });
 return {months,goals:goalRows,
   coveredGoalCount:goalRows.filter(g=>g.status==="covered").length,
   deadlineShortfallCount:goalRows.filter(g=>g.status==="deadline-shortfall").length,
   deadlineShortfallCzk:goalRows.reduce((sum,g)=>sum+cents(g.deadlineShortfallCzk??0),0)/100,
   beyondHorizonCount:goalRows.filter(g=>g.status==="beyond-horizon").length,
   dcaShortfallCzk:months.reduce((sum,m)=>sum+cents(m.dcaShortfallCzk),0)/100,
   dcaShortfallMonths:months.filter(m=>m.dcaShortfallCzk>0).length,
   goalsFundedCzk:goals.reduce((sum,s)=>sum+s.allocated,0)/100,
   unusedCzk:months.reduce((sum,m)=>sum+cents(m.unusedCzk),0)/100};
}


/** Compare the FIRE monthly contribution assumption with DCA planned for the
 * next full calendar months. Never add them together: they may describe the
 * same investments. This is a nominal contribution comparison, not a FIRE
 * projection or a claim that particular assets are retirement assets. */
export function compareFireContributionWithPlan(summary:NonNullable<ReturnType<typeof summarizeCombinedPlan>>,monthlyCzk:number,retirementAfterYears:number){
 if(!Number.isFinite(monthlyCzk)||monthlyCzk<0||monthlyCzk>1e9||
    !Number.isInteger(retirementAfterYears)||retirementAfterYears<0||retirementAfterYears>100)return null;
 const cents=(n:number)=>Math.round(n*100);
 const rows=summary.rows.slice(0,Math.min(12,retirementAfterYears*12)).map(row=>{
   const fire=cents(monthlyCzk),dca=cents(row.dcaCzk);
   return {month:row.month,fireContributionCzk:fire/100,dcaCzk:dca/100,
     differenceCzk:(dca-fire)/100,additionalIfSamePurposeCzk:Math.max(0,fire-dca)/100};
 });
 return {rows,fireContributionCzk:rows.reduce((s,r)=>s+cents(r.fireContributionCzk),0)/100,
   dcaCzk:rows.reduce((s,r)=>s+cents(r.dcaCzk),0)/100,
   additionalIfSamePurposeCzk:rows.reduce((s,r)=>s+cents(r.additionalIfSamePurposeCzk),0)/100,
   monthsBelowAssumption:rows.filter(r=>r.differenceCzk<0).length};
}


/** Read-only side-by-side comparison of two explicitly chosen priorities. */
export function compareCombinedFundingOrders(phases:readonly DcaPhase[],library:SavingsGoalLibrary,asOf:string,budgetCzk:number,horizonMonths=12,annualBudgetGrowthPct=0){
 const dcaFirst=simulateCombinedGoalBudget(phases,library,asOf,budgetCzk,"dca-first",horizonMonths,annualBudgetGrowthPct);
 const goalsFirst=simulateCombinedGoalBudget(phases,library,asOf,budgetCzk,"goals-first",horizonMonths,annualBudgetGrowthPct);
 if(!dcaFirst||!goalsFirst)return null;
 const diff=(a:number,b:number)=>(Math.round(a*100)-Math.round(b*100))/100;
 return {dcaFirst,goalsFirst,delta:{goalsFundedCzk:diff(goalsFirst.goalsFundedCzk,dcaFirst.goalsFundedCzk),
   dcaShortfallCzk:diff(goalsFirst.dcaShortfallCzk,dcaFirst.dcaShortfallCzk),unusedCzk:diff(goalsFirst.unusedCzk,dcaFirst.unusedCzk)}};
}
