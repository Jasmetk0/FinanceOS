import type {RetirementRiskResult} from "./risk.ts";

export const FIRE_BUDGET_SERIES=[
 {label:"Původní FIRE",color:"#73a9f5"},
 {label:"Plánované DCA",color:"#34b78f"},
 {label:"DCA s rozpočtem",color:"#db9c46"}
] as const;

/** Normalize before scaling to avoid overflow for very large finite capital. */
export function fireBudgetChartData(results:readonly RetirementRiskResult[],year:number){
 if(results.length!==3||!Number.isInteger(year)||year<0||results.some(r=>r.points.length!==results[0].points.length||
    !r.points[year]||r.points.some((p,i)=>p.year!==i||![p.p10RealCzk,p.medianRealCzk,p.p90RealCzk].every(v=>Number.isFinite(v)&&v>=0)||
    p.p10RealCzk>p.medianRealCzk||p.medianRealCzk>p.p90RealCzk)))return null;
 const years=results[0].points.length-1;
 const max=Math.max(1,...results.flatMap(r=>r.points.map(p=>p.p90RealCzk)));
 return {years,max,series:results.map((r,i)=>({...FIRE_BUDGET_SERIES[i],selected:r.points[year],points:r.points.map(p=>({
    year:p.year,x:64+p.year/Math.max(1,years)*624,
    medianY:180-p.medianRealCzk/max*156,
    lowY:180-p.p10RealCzk/max*156,
    highY:180-p.p90RealCzk/max*156
 }))}))};
}
