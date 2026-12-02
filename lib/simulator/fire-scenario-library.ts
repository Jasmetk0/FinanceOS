import {RETIREMENT_RISK_DEFAULTS,validateRetirementRisk,type RetirementRiskInputs} from "./risk.ts";
import {validateFireScenario,type FireScenario} from "./fire-scenario-comparison.ts";
export const FIRE_LIBRARY_KEY="financeos.fire-scenarios.v1";
export const FIRE_LIBRARY_LIMIT=30;
export const FIRE_LIBRARY_EVENT="financeos:fire-scenarios";
const EMPTY='{"version":1,"records":[]}';
export type FireLibrary={version:1;records:FireScenario[]};
const fields=Object.keys(RETIREMENT_RISK_DEFAULTS) as (keyof RetirementRiskInputs)[];
function canonicalScenario(raw:unknown):FireScenario{
 if(!raw||typeof raw!=="object")throw new RangeError("Neplatný FIRE scénář.");
 const s=raw as FireScenario;
 if(!s.inputs||typeof s.inputs!=="object"||Array.isArray(s.inputs)||
    fields.some(k=>!Object.hasOwn(s.inputs,k)||typeof s.inputs[k]!=="number"||!Number.isFinite(s.inputs[k])))
   throw new RangeError("FIRE scénář musí obsahovat všechny číselné parametry.");
 const inputs=Object.fromEntries(fields.map(k=>[k,s.inputs[k]])) as unknown as RetirementRiskInputs;
 validateRetirementRisk(inputs);
 const record={id:s.id,name:typeof s.name==="string"?s.name.trim():s.name,inputs};
 validateFireScenario(record);
 return record;
}
export function parseFireLibrary(raw:string):FireLibrary{
 if(raw.length>128000)throw new RangeError("Knihovna FIRE je příliš velká.");
 const value:unknown=JSON.parse(raw);
 if(!value||typeof value!=="object")throw new RangeError("Neplatná knihovna FIRE.");
 const r=value as FireLibrary;
 if(r.version!==1||!Array.isArray(r.records)||r.records.length>FIRE_LIBRARY_LIMIT)
   throw new RangeError("Nepodporovaný formát knihovny FIRE.");
 const records=r.records.map(canonicalScenario);
 if(new Set(records.map(s=>s.id)).size!==records.length)throw new RangeError("Duplicitní identita scénáře.");
 return {version:1,records};
}
export function addFireScenario(library:FireLibrary,scenario:FireScenario):FireLibrary{
 const record=canonicalScenario(scenario);
 if(library.records.length>=FIRE_LIBRARY_LIMIT||library.records.some(s=>s.id===record.id))
   throw new RangeError("Knihovna je plná nebo scénář již existuje.");
 return parseFireLibrary(JSON.stringify({version:1,records:[...library.records,record]}));
}
export function renameFireScenario(library:FireLibrary,id:string,name:string):FireLibrary{
 if(!library.records.some(s=>s.id===id))throw new RangeError("Scénář již neexistuje.");
 return parseFireLibrary(JSON.stringify({version:1,records:library.records.map(s=>s.id===id?{...s,name}:s)}));
}
export function removeFireScenario(library:FireLibrary,id:string):FireLibrary{
 if(!library.records.some(s=>s.id===id))throw new RangeError("Scénář již neexistuje.");
 return parseFireLibrary(JSON.stringify({version:1,records:library.records.filter(s=>s.id!==id)}));
}
export function readFireLibrary(){
 if(typeof window==="undefined")return EMPTY;
 try{return window.localStorage.getItem(FIRE_LIBRARY_KEY)??EMPTY;}catch{return "!unavailable";}
}
export function serverFireLibrary(){return EMPTY;}
export function subscribeFireLibrary(callback:()=>void){
 const onStorage=(e:StorageEvent)=>{if(e.key===FIRE_LIBRARY_KEY||e.key===null)callback();};
 window.addEventListener("storage",onStorage);window.addEventListener(FIRE_LIBRARY_EVENT,callback);
 return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(FIRE_LIBRARY_EVENT,callback);};
}
/** Best-effort stale-write check, not an atomic cross-tab transaction.
 * Storage failures propagate; never claim an unsaved change persisted. */
export function saveFireLibrary(expected:string,next:FireLibrary){
 const valid=parseFireLibrary(JSON.stringify(next));
 const actual=readFireLibrary();
 if(actual!==expected)throw new Error("Knihovna se změnila v jiné kartě. Zopakuj akci s aktuálními daty.");
 parseFireLibrary(actual);
 window.localStorage.setItem(FIRE_LIBRARY_KEY,JSON.stringify(valid));
 window.dispatchEvent(new Event(FIRE_LIBRARY_EVENT));
}

/** Explicit restore may repair malformed storage after user confirmation.
 * Validate the incoming copy before writing, and do not overwrite a newer
 * browser copy. Unlike ordinary edits, a corrupt prior value is permitted. */
export function restoreFireLibrary(expected:string,next:FireLibrary){
 const valid=parseFireLibrary(JSON.stringify(next));
 if(readFireLibrary()!==expected)throw new Error("Knihovna se mezitím změnila. Zopakuj obnovení.");
 window.localStorage.setItem(FIRE_LIBRARY_KEY,JSON.stringify(valid));
 window.dispatchEvent(new Event(FIRE_LIBRARY_EVENT));
}
