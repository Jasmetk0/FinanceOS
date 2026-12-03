import {simulate} from "../simulator/engine.ts";
import {buildSimulationAnalysis,parseAiSimulationInputs} from "./ai-simulation-evidence.ts";
import type {LocalFinding} from "./local-analysis.ts";
/** Presentation only: recompute from exact scenario, and require matching
 * deterministic evidence. Never parse numeric values from model prose. */
export function simulationPresentation(raw:unknown,evidence:readonly LocalFinding[]){
 const inputs=parseAiSimulationInputs(raw);if(!inputs)return null;
 const report=buildSimulationAnalysis(inputs);
 if(!report||evidence.length!==report.findings.length||!report.findings.every(f=>evidence.some(e=>e.id===f.id&&e.title===f.title&&e.status===f.status&&e.detail===f.detail)))return null;
 const forecast=simulate(inputs,inputs.years*12);
 const points=forecast.points.filter(p=>p.month%12===0).map(p=>({year:p.month/12,nominalCzk:p.nominalCzk,realCzk:p.realCzk,paidInCzk:p.paidInCzk}));
 return {inputs,points,terminal:points[points.length-1],monthlyWithdrawalRealCzk:forecast.last.realCzk*inputs.withdrawalRatePct/100/12,goalRealCzk:forecast.goalRealCzk,firstGoalMonth:inputs.targetMonthlyIncomeCzk>0?forecast.firstGoalMonth:null};
}
