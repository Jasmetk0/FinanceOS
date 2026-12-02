import {DEFAULT_CASH_FLOW_ALERT_THRESHOLDS,parseCashFlowAlertThresholds,type CashFlowAlertThresholds} from "./cash-flow-alerts.ts";
export const CASH_FLOW_ALERT_SETTINGS_KEY="financeos.cash-flow-alert-settings.v1";
const EVENT="financeos:cash-flow-alert-settings";
const EMPTY="";
const UNAVAILABLE="!unavailable";
type StoragePort=Pick<Storage,"getItem"|"setItem">;
export function parseCashFlowAlertSettings(raw:string){
 if(raw===EMPTY)return {...DEFAULT_CASH_FLOW_ALERT_THRESHOLDS};
 if(raw.length>1024)return null;
 try{
   const r:unknown=JSON.parse(raw);
   if(!r||typeof r!=="object"||Array.isArray(r)||Object.keys(r).length!==2||!("version" in r)||r.version!==1||!("thresholds" in r))return null;
   return parseCashFlowAlertThresholds(r.thresholds);
 }catch{return null;}
}
export function readCashFlowAlertSettings(storage?:StoragePort){
 try{return (storage??window.localStorage).getItem(CASH_FLOW_ALERT_SETTINGS_KEY)??EMPTY;}catch{return UNAVAILABLE;}
}
export function serverCashFlowAlertSettings(){return EMPTY;}
export function subscribeCashFlowAlertSettings(callback:()=>void){
 const listener=(e:StorageEvent)=>{if(e.key===CASH_FLOW_ALERT_SETTINGS_KEY||e.key===null)callback();};
 window.addEventListener("storage",listener);window.addEventListener(EVENT,callback);
 return ()=>{window.removeEventListener("storage",listener);window.removeEventListener(EVENT,callback);};
}
/** Explicit save only. Compare the observed raw snapshot before writing.
 * localStorage is not a transactional cross-tab compare-and-swap. */
export function saveCashFlowAlertSettings(expected:string,thresholds:CashFlowAlertThresholds,storage?:StoragePort){
 const valid=parseCashFlowAlertThresholds(thresholds);
 if(!valid)throw new RangeError("Neplatné hranice upozornění.");
 if(!parseCashFlowAlertSettings(expected))throw new Error("Nastavení je poškozené nebo nedostupné. Nebylo přepsáno.");
 const target=storage??window.localStorage;
 if(readCashFlowAlertSettings(target)!==expected)throw new Error("Nastavení se mezitím změnilo. Načti aktuální hodnoty.");
 const next=JSON.stringify({version:1,thresholds:valid});
 target.setItem(CASH_FLOW_ALERT_SETTINGS_KEY,next);
 if(!storage)window.dispatchEvent(new Event(EVENT));
 return next;
}
/** Separate explicit recovery; never called automatically. */
export function recoverCashFlowAlertSettings(expected:string,storage?:StoragePort){
 const target=storage??window.localStorage;
 if(expected===UNAVAILABLE||readCashFlowAlertSettings(target)!==expected)throw new Error("Nastavení není dostupné nebo se změnilo.");
 const next=JSON.stringify({version:1,thresholds:DEFAULT_CASH_FLOW_ALERT_THRESHOLDS});
 target.setItem(CASH_FLOW_ALERT_SETTINGS_KEY,next);
 if(!storage)window.dispatchEvent(new Event(EVENT));
 return next;
}
