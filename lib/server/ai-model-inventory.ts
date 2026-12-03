import {MODEL_INVENTORY_SCHEMA,parseModelInventory,inventoryModelName,type InstalledModel} from "../shared/ai-model-inventory.ts";
const ENDPOINT="http://127.0.0.1:11434/api/tags";
const LIMIT=256*1024;
export async function readModelInventory(fetcher:typeof fetch=fetch,signal?:AbortSignal){
 const deadline=AbortSignal.timeout(5000);
 const response=await fetcher(ENDPOINT,{method:"GET",cache:"no-store",redirect:"error",signal:signal?AbortSignal.any([signal,deadline]):deadline});
 if(!response.ok){void response.body?.cancel().catch(()=>{});throw Error("Inventory unavailable");}
 const reader=response.body?.getReader();if(!reader)throw Error("Missing inventory");
 const decoder=new TextDecoder("utf-8",{fatal:true});let text="",bytes=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>LIMIT)throw Error("Inventory too large");text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}
 finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
 const raw:unknown=JSON.parse(text);
 if(!raw||typeof raw!=="object"||!Array.isArray((raw as {models?:unknown}).models))throw Error("Invalid inventory");
 const entries=(raw as {models:unknown[]}).models;
 if(entries.length>128)throw Error("Inventory too large");
 const models:InstalledModel[]=[];let excludedCount=0;
 for(const entry of entries){
   if(!entry||typeof entry!=="object"||Array.isArray(entry))throw Error("Invalid inventory row");
   const e=entry as Record<string,unknown>;
   // Exclude unsupported names and known cloud identifiers, not a proof of offline execution.
   if(!inventoryModelName(e.name)){excludedCount++;continue;}
   if(typeof e.digest!=="string"||typeof e.size!=="number")throw Error("Invalid model metadata");
   models.push({name:e.name,digest:e.digest,sizeBytes:e.size});
 }
 models.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
 const parsed=parseModelInventory({schema:MODEL_INVENTORY_SCHEMA,models,excludedCount});
 if(!parsed)throw Error("Invalid inventory");
 return parsed;
}
