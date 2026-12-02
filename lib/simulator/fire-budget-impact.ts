import {validateRetirementRisk,type RetirementRiskInputs} from "../simulator/risk.ts";

type ScheduledMonth={month:string;dcaPlannedCzk:number;dcaFundedCzk:number};
/** Deterministic accumulation-only sensitivity, not a Monte Carlo result.
 * The selected 12–60 month budget schedule replaces (never supplements)
 * FIRE contributions, up to retirement. Thereafter the original scenario
 * resumes on its original annual contribution-growth clock.
 * Model month zero is the beginning of the next full calendar month.
 * Goal savings are separate cash and do not enter retirement capital.
 */
export function projectFireBudgetImpact(input:RetirementRiskInputs,schedule:readonly ScheduledMonth[],horizonMonths=12){
 validateRetirementRisk(input);
 const months=input.retirementAfterYears*12;
 if(!Number.isInteger(horizonMonths)||horizonMonths<1||horizonMonths>60)return null;
 const first=Math.min(horizonMonths,months);
 if(schedule.length<first||schedule.length>horizonMonths)return null;
 let last=-1;
 for(const row of schedule){
   const match=/^(\d{4})-(0[1-9]|1[0-2])$/.exec(row.month);
   if(!match)return null;
   const index=Number(match[1])*12+Number(match[2])-1;
   if(last!==-1&&index!==last+1)return null;
   last=index;
   if(![row.dcaPlannedCzk,row.dcaFundedCzk].every(n=>Number.isFinite(n)&&n>=0)||
     row.dcaFundedCzk>row.dcaPlannedCzk)return null;
 }
 const gross=Math.pow(1+input.expectedAnnualReturnPct/100,1/12);
 const inflation=1+input.annualInflationPct/100;
 const increase=1+input.annualContributionIncreasePct/100;
 let baseline=input.initialCzk,planned=baseline,funded=baseline;
 const points=[{year:0,age:input.currentAge,baselineRealCzk:baseline,plannedRealCzk:planned,fundedRealCzk:funded}];
 for(let m=1;m<=months;m++){
   const contribution=input.monthlyContributionCzk*Math.pow(increase,Math.floor((m-1)/12));
   const replacement=m<=first?schedule[m-1]:null;
   baseline=baseline*gross+contribution;
   planned=planned*gross+(replacement?.dcaPlannedCzk??contribution);
   funded=funded*gross+(replacement?.dcaFundedCzk??contribution);
   const deflator=Math.pow(inflation,m/12);
   if(![baseline,planned,funded,deflator,baseline/deflator,planned/deflator,funded/deflator].every(Number.isFinite)||deflator<=0)return null;
   if(m%12===0)points.push({year:m/12,age:input.currentAge+m/12,baselineRealCzk:baseline/deflator,plannedRealCzk:planned/deflator,fundedRealCzk:funded/deflator});
 }
 const scheduledShortfallCents=schedule.slice(0,first).reduce((sum,r)=>sum+Math.round(r.dcaPlannedCzk*100)-Math.round(r.dcaFundedCzk*100),0);
 if(!Number.isSafeInteger(scheduledShortfallCents))return null;
 const final=points[points.length-1];
 const budgetImpactRealCzk=Math.max(0,final.plannedRealCzk-final.fundedRealCzk);
 const fireTargetRealCzk=input.retirementIncomeMonthlyRealCzk*12/(input.goalWithdrawalRatePct/100);
 if(![budgetImpactRealCzk,fireTargetRealCzk].every(Number.isFinite))return null;
 return {points,final,budgetImpactRealCzk,fireTargetRealCzk,replacedMonths:first,
   scheduledDcaShortfallCzk:scheduledShortfallCents/100};
}
