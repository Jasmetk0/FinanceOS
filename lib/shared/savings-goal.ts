import {validCalendarDate} from "./time-machine.ts";

export type SavingsGoalInput={
  asOf:string;deadline:string;targetCzk:number;reservedCzk:number;monthlyCzk:number;
};

/** Nominal cash funding only. Deposits are scheduled on the first of each
 * following UTC month through the deadline inclusive. No return, borrowing,
 * market valuation, automatic allocation or reuse of other goal balances. */
export function calculateSavingsGoal(input:SavingsGoalInput){
  const {asOf,deadline,targetCzk,reservedCzk,monthlyCzk}=input;
  if(!validCalendarDate(asOf)||!validCalendarDate(deadline)||
     asOf<"1900-01-01"||deadline>"2200-12-31"||deadline<asOf)return null;
  if(![targetCzk,reservedCzk,monthlyCzk].every(n=>Number.isFinite(n)&&n>=0&&n<=1e9)||targetCzk<=0)return null;
  const target=Math.round(targetCzk*100),reserved=Math.round(reservedCzk*100),monthly=Math.round(monthlyCzk*100);
  if(target<=0)return null;
  const monthIndex=(date:string)=>Number(date.slice(0,4))*12+Number(date.slice(5,7))-1;
  const first=monthIndex(asOf)+1,last=monthIndex(deadline);
  const deposits=Math.max(0,last-first+1);
  const gap=Math.max(0,target-reserved);
  const projected=reserved+monthly*deposits;
  const required=deposits>0?Math.ceil(gap/deposits):gap===0?0:null;
  if(!Number.isSafeInteger(projected))return null;
  const needed=gap===0?0:monthly>0?Math.ceil(gap/monthly):null;
  const dateForMonth=(index:number)=>String(Math.floor(index/12)).padStart(4,"0")+"-"+String(index%12+1).padStart(2,"0")+"-01";
  return {
    deposits,firstDeposit:deposits>0?dateForMonth(first):null,
    lastDeposit:deposits>0?dateForMonth(last):null,
    remainingCzk:gap/100,projectedCzk:projected/100,
    shortfallCzk:Math.max(0,target-projected)/100,
    requiredMonthlyCzk:required===null?null:required/100,
    additionalMonthlyCzk:required===null?null:Math.max(0,required-monthly)/100,
    fundedPct:Math.min(100,reserved/target*100),
    projectedPct:Math.min(100,projected/target*100),
    fundedByDeadline:projected>=target,
    completionDate:needed===0?asOf:needed!==null&&needed<=deposits?dateForMonth(first+needed-1):null,
  };
}
