import {runRetirementMonteCarlo,validateRetirementRisk,type RetirementRiskInputs} from "./risk.ts";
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
export function compareFireScenarios(scenarios:readonly FireScenario[],basis:FireComparisonBasis){
 if(scenarios.length<2||scenarios.length>FIRE_COMPARISON_LIMIT||new Set(scenarios.map(s=>s.id)).size!==scenarios.length)
   throw new RangeError("Porovnej 2–4 unikátní scénáře.");
 const aligned=scenarios.map(s=>{
   validateFireScenario(s);
   const inputs={...s.inputs,currentAge:basis.currentAge,years:basis.years,trials:basis.trials,seed:basis.seed};
   validateRetirementRisk(inputs);
   return {id:s.id,name:s.name.trim(),inputs};
 });
 // Full validation before the first expensive run.
 const rows=aligned.map(s=>({...s,result:runRetirementMonteCarlo(s.inputs)}));
 const baseline=rows[0].result;
 return {basis:{...basis},rows:rows.map(r=>({...r,delta:{
   capitalPp:r.result.retirementGoalHitPct-baseline.retirementGoalHitPct,
   fundingPp:r.result.incomeFundedPct-baseline.incomeFundedPct,
   jointPp:r.result.jointSuccessPct-baseline.jointSuccessPct,
   medianFinalCzk:r.result.medianFinalRealCzk-baseline.medianFinalRealCzk
 }}))};
}
