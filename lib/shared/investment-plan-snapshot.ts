import {normalizeDcaPhases,type DcaPhase} from "./dca-calendar.ts";
import {normalizePositionLimits,type PositionLimit} from "./direct-position-risk.ts";
import {normalizeBudgets,type BudgetLimit} from "./position-budgets.ts";

import {normalizeLookthroughLimits,type LookthroughLimit} from "../xray/lookthrough-limits.ts";
import {normalizeSectorLimits,type SectorLimit} from "../xray/sector-limits.ts";

import {normalizeLocationLimits,type LocationLimit} from "../xray/location-limits.ts";

import {parseFireLibrary,type FireLibrary} from "../simulator/fire-scenario-library.ts";

import {parseSavingsGoals,type SavingsGoalLibrary} from "./savings-goal-library.ts";

// Optional fields keep version-1 backups readable without changing their canonical empty shape.
export type InvestmentPlanSnapshot={version:1;dca:DcaPhase[];weights:PositionLimit[];budgets:BudgetLimit[];lookthrough?:LookthroughLimit[];sectors?:SectorLimit[];locations?:LocationLimit[];fire?:FireLibrary;savingsGoals?:SavingsGoalLibrary};
export type SavedInvestmentPlan={revision:string|null;updatedAt:string|null;snapshot:InvestmentPlanSnapshot|null};

export function validateInvestmentPlanSnapshot(input:unknown):InvestmentPlanSnapshot {
  if(!input||typeof input!=="object")throw new RangeError("Neplatná záloha plánů.");
  const value=input as Record<string,unknown>;
  if(value.version!==1)throw new RangeError("Nepodporovaná verze zálohy plánů.");
  function checked<T>(raw:unknown,normalize:(input:unknown)=>T[]):T[]{
    if(!Array.isArray(raw)||raw.length>500)throw new RangeError("Neplatný seznam plánů.");
    for(const entry of raw){
      if(!entry||typeof entry!=="object"||typeof entry.label!=="string"||entry.label.length>200)
        throw new RangeError("Neplatný název plánu.");
    }
    const normalized=normalize(raw);
    if(normalized.length!==raw.length)throw new RangeError("Záloha obsahuje neplatný nebo duplicitní plán.");
    return normalized;
  }
  const lookthrough=Object.hasOwn(value,"lookthrough")?checked(value.lookthrough,normalizeLookthroughLimits):[];
  const sectors=Object.hasOwn(value,"sectors")?checked(value.sectors,normalizeSectorLimits):[];
  const locations=Object.hasOwn(value,"locations")?checked(value.locations,normalizeLocationLimits):[];
  const fire=Object.hasOwn(value,"fire")?parseFireLibrary(JSON.stringify(value.fire)):{version:1 as const,records:[]};
  const savingsGoals=Object.hasOwn(value,"savingsGoals")?parseSavingsGoals(JSON.stringify(value.savingsGoals)):{version:1 as const,records:[]};
  return {version:1,dca:checked(value.dca,normalizeDcaPhases),weights:checked(value.weights,normalizePositionLimits),budgets:checked(value.budgets,normalizeBudgets),...(lookthrough.length?{lookthrough}:{}),...(sectors.length?{sectors}:{}),...(locations.length?{locations}:{}),...(fire.records.length?{fire}:{}),...(savingsGoals.records.length?{savingsGoals}:{})};
}
