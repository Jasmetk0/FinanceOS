import {runRetirementMonteCarlo,validateRetirementRisk,type RetirementRiskInputs,type RetirementRiskResult} from "./risk.ts";
export const FIRE_COMPARISON_LIMIT=4;
export type FireScenario={id:string;name:string;inputs:RetirementRiskInputs};
export type FireComparisonBasis=Pick<RetirementRiskInputs,"currentAge"|"years"|"trials"|"seed">;
export function validateFireScenario(s:FireScenario){
 if(!s||typeof s.id!=="string"||!s.id.trim()||s.id.length>100||typeof s.name!=="string"||!s.name.trim()||s.name.length>60||!s.inputs)
   throw new RangeError("Scénář musí mít identitu a název do 60 znaků.");
 validateRetirementRisk(s.inputs);
}
/** Keep all cash flow and economic assumptions per scenario; synchronize
 * only the age axis, simulation length and Gaussian random stream. The
 * same standardized shocks need not imply the same returns if a scenario
 * changes mean/volatility. A shorter retirement start is not a shorter
 * simulation. Do not silently clamp a retirement date outside the horizon. */
export function alignFireScenarios(scenarios:readonly FireScenario[],basis:FireComparisonBasis){
 if(scenarios.length<2||scenarios.length>FIRE_COMPARISON_LIMIT||new Set(scenarios.map(s=>s.id)).size!==scenarios.length)
   throw new RangeError("Porovnej 2–4 unikátní scénáře.");
 return scenarios.map(s=>{
   validateFireScenario(s);
   const inputs={...s.inputs,currentAge:basis.currentAge,years:basis.years,trials:basis.trials,seed:basis.seed};
   validateRetirementRisk(inputs);
   return {id:s.id,name:s.name.trim(),inputs};
 });
}
export function assembleFireComparison(aligned:readonly FireScenario[],basis:FireComparisonBasis,results:readonly RetirementRiskResult[]){
 if(aligned.length<2||aligned.length>FIRE_COMPARISON_LIMIT||results.length!==aligned.length||
    results.some(r=>r.trials!==basis.trials||r.points.length!==basis.years+1))
   throw new RangeError("Výsledky neodpovídají scénářům.");
 const rows=aligned.map((s,i)=>({...s,result:results[i]}));
 const baseline=rows[0].result;
 return {basis:{...basis},rows:rows.map(r=>({...r,delta:{
   capitalPp:r.result.retirementGoalHitPct-baseline.retirementGoalHitPct,
   fundingPp:r.result.incomeFundedPct-baseline.incomeFundedPct,
   jointPp:r.result.jointSuccessPct-baseline.jointSuccessPct,
   medianFinalCzk:r.result.medianFinalRealCzk-baseline.medianFinalRealCzk
 }}))};
}

export function compareFireScenarios(scenarios:readonly FireScenario[],basis:FireComparisonBasis){
 const aligned=alignFireScenarios(scenarios,basis);
 return assembleFireComparison(aligned,basis,aligned.map(s=>runRetirementMonteCarlo(s.inputs)));
}
