import type {SimulatorPoint} from "./engine.ts";
export function parseIncomeYield(raw:string):number|null{
 if(raw.trim()==="")return null;
 const n=Number(raw);
 return Number.isFinite(n)&&n>=0&&n<=100?n:null;
}
function finiteNonnegative(value:number){return Number.isFinite(value)&&value>=0;}
export function passiveIncomeAtPoint(point:Pick<SimulatorPoint,"month"|"nominalCzk"|"realCzk">,yieldPct:number,targetMonthlyRealCzk:number,withdrawalRatePct:number){
 if(!finiteNonnegative(point.nominalCzk)||!finiteNonnegative(point.realCzk)||
   !finiteNonnegative(yieldPct)||yieldPct>100||!finiteNonnegative(targetMonthlyRealCzk)||
   !Number.isFinite(withdrawalRatePct)||withdrawalRatePct<=0||withdrawalRatePct>100)return null;
 const annualNominal=point.nominalCzk*(yieldPct/100);
 const annualReal=point.realCzk*(yieldPct/100);
 const monthlyReal=annualReal/12;
 const monthlyWithdrawalReal=point.realCzk*(withdrawalRatePct/100)/12;
 const remainingReal=Math.max(0,targetMonthlyRealCzk-monthlyReal);
 const capitalNeededReal=yieldPct>0?targetMonthlyRealCzk/(yieldPct/100)*12:targetMonthlyRealCzk===0?0:null;
 return {month:point.month,annualNominal,annualReal,monthlyNominal:annualNominal/12,monthlyReal,monthlyWithdrawalReal,remainingReal,
   capitalNeededReal:capitalNeededReal!==null&&Number.isFinite(capitalNeededReal)?capitalNeededReal:null};
}
/** Existing projection only; no simulated income payments or reinvestment. */
export function passiveIncomeMilestones(points:readonly SimulatorPoint[],selectedMonth:number){
 if(!points.length)return [];
 const end=points.length-1;
 const selected=Math.max(0,Math.min(end,Number.isFinite(selectedMonth)?Math.trunc(selectedMonth):0));
 return [...new Set([0,selected,end])].sort((a,b)=>a-b).map(i=>points[i]);
}
