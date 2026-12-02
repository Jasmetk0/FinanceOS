import {evaluateCashFlowAlerts,parseCashFlowAlertThresholds,type CashFlowAlertThresholds,type CashFlowAlert} from "./cash-flow-alerts.ts";
import type {parseCashFlowComparison} from "./cash-flow-comparison.ts";
export const CASH_FLOW_HISTORY_KEY="financeos.cash-flow-alert-history.v1";
export const CASH_FLOW_HISTORY_LIMIT=60;
const IDS=["coverage","negative-net","savings-drop","income-drop"] as const;
const EVENT="financeos:cash-flow-alert-history";
const EMPTY="";
const UNAVAILABLE="!unavailable";
type Status=CashFlowAlert["status"];
type StoragePort=Pick<Storage,"getItem"|"setItem">;
type Comparison=ReturnType<typeof parseCashFlowComparison>;
export type CashFlowHistoryEntry={savedAt:string;previousFrom:string;recentTo:string;period:3|6|12;thresholds:CashFlowAlertThresholds;statuses:Record<typeof IDS[number],Status>};
const index=(s:unknown)=>typeof s==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s)?Number(s.slice(0,4))*12+Number(s.slice(5,7))-1:NaN;
function parseEntry(raw:unknown):CashFlowHistoryEntry|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==6||typeof r.savedAt!=="string"||!Number.isFinite(Date.parse(r.savedAt))||new Date(r.savedAt).toISOString()!==r.savedAt||
 typeof r.previousFrom!=="string"||typeof r.recentTo!=="string"||(r.period!==3&&r.period!==6&&r.period!==12)||
 index(r.recentTo)-index(r.previousFrom)!==2*r.period-1||index(r.recentTo)>=index(r.savedAt.slice(0,7)))return null;
 const thresholds=parseCashFlowAlertThresholds(r.thresholds);
 if(!thresholds||!r.statuses||typeof r.statuses!=="object"||Array.isArray(r.statuses))return null;
 const statuses=r.statuses as Record<string,unknown>;
 if(Object.keys(statuses).length!==4||!IDS.every(id=>["attention","observed","unavailable"].includes(String(statuses[id]))&&typeof statuses[id]==="string"))return null;
 return {savedAt:r.savedAt,previousFrom:r.previousFrom,recentTo:r.recentTo,period:r.period,thresholds,statuses:Object.fromEntries(IDS.map(id=>[id,statuses[id]])) as CashFlowHistoryEntry["statuses"]};
}
export function parseCashFlowHistory(raw:string):CashFlowHistoryEntry[]|null{
 if(raw===EMPTY)return [];
 if(raw.length>64000)return null;
 try{
   const r=JSON.parse(raw);
   if(!r||typeof r!=="object"||Object.keys(r).length!==2||r.version!==1||!Array.isArray(r.entries)||r.entries.length>CASH_FLOW_HISTORY_LIMIT)return null;
   const entries=r.entries.map(parseEntry);
   if(entries.some((e:CashFlowHistoryEntry|null)=>!e))return null;
   return entries as CashFlowHistoryEntry[];
 }catch{return null;}
}
export function createCashFlowHistoryEntry(report:Comparison,thresholds:CashFlowAlertThresholds,savedAt:string):CashFlowHistoryEntry{
 const entry=parseEntry({savedAt,previousFrom:report.previous.from,recentTo:report.recent.to,period:report.recent.expectedMonths,
 thresholds,statuses:Object.fromEntries(evaluateCashFlowAlerts(report,thresholds).map(a=>[a.id,a.status]))});
 if(!entry)throw new RangeError("Neplatný snímek upozornění.");
 return entry;
}
export function readCashFlowHistory(storage?:StoragePort){
 try{return (storage??window.localStorage).getItem(CASH_FLOW_HISTORY_KEY)??EMPTY;}catch{return UNAVAILABLE;}
}
export function serverCashFlowHistory(){return EMPTY;}
export function subscribeCashFlowHistory(callback:()=>void){
 const listener=(e:StorageEvent)=>{if(e.key===CASH_FLOW_HISTORY_KEY||e.key===null)callback();};
 window.addEventListener("storage",listener);window.addEventListener(EVENT,callback);
 return ()=>{window.removeEventListener("storage",listener);window.removeEventListener(EVENT,callback);};
}
function write(expected:string,entries:CashFlowHistoryEntry[],storage?:StoragePort){
 const target=storage??window.localStorage;
 if(expected===UNAVAILABLE||readCashFlowHistory(target)!==expected)throw new Error("Historie se změnila nebo není dostupná. Zopakuj akci.");
 const next=JSON.stringify({version:1,entries});
 target.setItem(CASH_FLOW_HISTORY_KEY,next);
 if(!storage)window.dispatchEvent(new Event(EVENT));
 return next;
}
/** Append explicit observations only; never infer that a warning was resolved.
 * Capacity is bounded; do not silently discard old observations. */
export function appendCashFlowHistory(expected:string,entry:CashFlowHistoryEntry,storage?:StoragePort){
 const old=parseCashFlowHistory(expected),valid=parseEntry(entry);
 if(!old||!valid)throw new Error("Historie nebo snímek nejsou platné.");
 if(old.length>=CASH_FLOW_HISTORY_LIMIT)throw new Error("Historie je plná. Odstraň historii před uložením dalšího snímku.");
 const signature=(e:CashFlowHistoryEntry)=>JSON.stringify([e.previousFrom,e.recentTo,e.period,e.thresholds,e.statuses]);
 if(old.some(e=>signature(e)===signature(valid)))throw new Error("Stejný výsledek pro toto období a hranice už je uložen.");
 return write(expected,[valid,...old],storage);
}
export function clearCashFlowHistory(expected:string,storage?:StoragePort){
 return write(expected,[],storage);
}
