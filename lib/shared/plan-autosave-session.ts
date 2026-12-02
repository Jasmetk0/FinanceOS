import {readSavingsGoals,SAVINGS_GOALS_KEY,SAVINGS_GOALS_EVENT} from "./savings-goal-library";
import {readFireLibrary,FIRE_LIBRARY_KEY,FIRE_LIBRARY_EVENT} from "../simulator/fire-scenario-library";
import {createPlanAutosave,AUTOSAVE_OFF} from "./plan-autosave-core";
import {readDcaPhases} from "./dca-calendar";
import {readPositionLimits} from "./direct-position-risk";
import {readBudgets} from "./position-budgets";
import {readLookthroughLimits} from "../xray/lookthrough-limits";
import {readLocationLimits} from "../xray/location-limits";
import {readSectorLimits} from "../xray/sector-limits";
import {validateInvestmentPlanSnapshot,type SavedInvestmentPlan} from "./investment-plan-snapshot";

export function readLocalInvestmentPlan(){
  return validateInvestmentPlanSnapshot({version:1,dca:JSON.parse(readDcaPhases()),weights:JSON.parse(readPositionLimits()),budgets:JSON.parse(readBudgets()),lookthrough:JSON.parse(readLookthroughLimits()),sectors:JSON.parse(readSectorLimits()),locations:JSON.parse(readLocationLimits()),fire:JSON.parse(readFireLibrary()),savingsGoals:JSON.parse(readSavingsGoals())});
}
const worker=createPlanAutosave(readLocalInvestmentPlan,async(snapshot,revision)=>{
  const response=await fetch("/api/investment-plan-backup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({expectedRevision:revision,snapshot})});
  const payload=await response.json();
  if(!response.ok)throw Error(payload.error||"Automatické uložení selhalo.");
  return payload as SavedInvestmentPlan;
});
let detach:(()=>void)|null=null;
const keys=new Set(["financeos.dca.phases.v1","financeos.direct-position-limits.v1","financeos.position-budgets.v1","financeos.xray.isin-limits.v1","financeos.xray.sector-limits.v1","financeos.xray.location-limits.v1",FIRE_LIBRARY_KEY,SAVINGS_GOALS_KEY]);
const events=["financeos:dca-phases","financeos:direct-position-limits","financeos:position-budgets","financeos:xray-isin-limits","financeos:xray-sector-limits","financeos:xray-location-limits",FIRE_LIBRARY_EVENT,SAVINGS_GOALS_EVENT];
export const readPlanAutosave=worker.getState;
export const subscribePlanAutosave=worker.subscribe;
export const serverPlanAutosave=()=>AUTOSAVE_OFF;
export function enablePlanAutosave(remote:SavedInvestmentPlan){
  if(!worker.enable(remote))return false;
  detach?.();
  const onStorage=(event:StorageEvent)=>{
    if(event.key===null||keys.has(event.key))worker.pause("Plány se změnily v jiné kartě. Načti a ověř kopii.");
  };
  for(const name of events)window.addEventListener(name,worker.changed);
  window.addEventListener("storage",onStorage);
  detach=()=>{for(const name of events)window.removeEventListener(name,worker.changed);window.removeEventListener("storage",onStorage);};
  return true;
}
export function stopPlanAutosave(){
  if(!worker.stop())return false;
  detach?.();detach=null;return true;
}
