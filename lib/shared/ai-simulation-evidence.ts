import {simulate,type SimulatorInputs} from "../simulator/engine.ts";
import type {LocalAnalysis} from "./local-analysis.ts";
export const SIMULATION_ANALYSIS_SCHEMA="financeos-simulation-analysis-v1" as const;
export const AI_SIMULATION_FIELDS=[
 {key:"initialCzk",label:"Počáteční kapitál (Kč)",min:0,max:1e12,step:1},
 {key:"monthlyContributionCzk",label:"Měsíční vklad (Kč)",min:0,max:1e9,step:1},
 {key:"years",label:"Horizont (roky)",min:1,max:60,step:1},
 {key:"annualReturnPct",label:"Předpokládaný roční výnos (%)",min:-50,max:50,step:0.1},
 {key:"annualInflationPct",label:"Předpokládaná roční inflace (%)",min:-5,max:20,step:0.1},
 {key:"annualContributionIncreasePct",label:"Roční růst vkladů (%)",min:-20,max:20,step:0.1},
 {key:"withdrawalRatePct",label:"Roční míra výběru (%)",min:0.1,max:20,step:0.1},
 {key:"targetMonthlyIncomeCzk",label:"Cílový měsíční příjem v dnešních Kč",min:0,max:1e8,step:1},
] as const;
export type AiSimulationDraft=Record<keyof SimulatorInputs,string>;
export function emptyAiSimulationDraft():AiSimulationDraft{return Object.fromEntries(AI_SIMULATION_FIELDS.map(f=>[f.key,""])) as AiSimulationDraft;}
export function parseAiSimulationInputs(raw:unknown):SimulatorInputs|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==AI_SIMULATION_FIELDS.length)return null;
 for(const f of AI_SIMULATION_FIELDS){
   const n=r[f.key];
   if(!Object.hasOwn(r,f.key)||typeof n!=="number"||!Number.isFinite(n)||n<f.min||n>f.max||
      (f.step===1&&!Number.isSafeInteger(n)))return null;
 }
 return Object.fromEntries(AI_SIMULATION_FIELDS.map(f=>[f.key,r[f.key]])) as unknown as SimulatorInputs;
}
export function parseAiSimulationDraft(draft:AiSimulationDraft):SimulatorInputs|null{
 const entries=AI_SIMULATION_FIELDS.map(f=>[f.key,/^-?\d+(?:\.\d+)?$/.test(draft[f.key])?Number(draft[f.key]):NaN]);
 return parseAiSimulationInputs(Object.fromEntries(entries));
}
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
const safe=(n:number)=>Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER/100;
/** A hypothetical calculation, not account evidence. Both browser and server
 * independently recompute the existing deterministic engine from explicit inputs. */
export function buildSimulationAnalysis(raw:unknown):LocalAnalysis|null{
 const input=parseAiSimulationInputs(raw);if(!input)return null;
 try{
   const forecast=simulate(input,input.years*12);
   const p=forecast.last;
   const monthlyReal=p.realCzk*input.withdrawalRatePct/100/12;
   const gain=p.nominalCzk-p.paidInCzk;
   if(!forecast.points.every(point=>[point.nominalCzk,point.realCzk,point.paidInCzk,point.targetNominalCzk].every(safe))||
      ![forecast.goalRealCzk,monthlyReal,gain].every(safe))return null;
   const goal=input.targetMonthlyIncomeCzk===0?"Cíl příjmu nebyl stanoven. ":forecast.firstGoalMonth===null?"Cíl nebyl v tomto horizontu dosažen. ":"První dosažení modelového cíle: měsíc "+forecast.firstGoalMonth+". ";
   return {schema:SIMULATION_ANALYSIS_SCHEMA,findings:[
    {id:"simulation-capital",title:"Hypotetický vývoj kapitálu",status:"observed",detail:"Výpočet za "+input.years+" let: nominální konečný kapitál "+money(p.nominalCzk)+", v dnešní kupní síle "+money(p.realCzk)+". Počáteční kapitál a součet vkladů "+money(p.paidInCzk)+". Modelové nominální zhodnocení "+money(gain)+". Efektivní roční sazby, vklady na konci měsíce, růst vkladů po 12 měsících. Konstantní předpoklady bez volatility, poplatků a daní; nejde o předpověď ani skutečný stav účtu."},
    {id:"simulation-income",title:"Hypotetický příjem a cíl",status:"observed",detail:"Modelový měsíční výběr v dnešní kupní síle při zadané míře výběru: "+money(monthlyReal)+". Kapitál potřebný pro zadaný měsíční cíl v dnešních Kč: "+money(forecast.goalRealCzk)+". "+goal+"Jde pouze o aritmetickou míru výběru, nikoli garantovaný pasivní příjem, dividendový výnos nebo simulaci udržitelnosti čerpání."}
   ]};
 }catch{return null;}
}
