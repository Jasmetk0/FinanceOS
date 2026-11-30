import {normalizeDcaPhases,type DcaPhase} from "./dca-calendar.ts";
import {normalizePositionLimits,type PositionLimit} from "./direct-position-risk.ts";
import {normalizeBudgets,type BudgetLimit} from "./position-budgets.ts";

export type InvestmentPlanSnapshot={version:1;dca:DcaPhase[];weights:PositionLimit[];budgets:BudgetLimit[]};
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
  return {version:1,dca:checked(value.dca,normalizeDcaPhases),weights:checked(value.weights,normalizePositionLimits),budgets:checked(value.budgets,normalizeBudgets)};
}
