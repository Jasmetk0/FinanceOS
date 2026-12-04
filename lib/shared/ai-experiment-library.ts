import {MAX_CHECKPOINT_BYTES,parseExperimentCheckpoint,type ExperimentCheckpoint,type Manifest} from "./ai-browser-experiment.ts";
export const LIBRARY_SCHEMA="financeos-experiment-library-v1" as const;
export const MAX_LIBRARY_ENTRIES=8,MAX_LIBRARY_BYTES=16*1024*1024;
type Entry={id:string;name:string;savedAt:string;checkpointJson:string};
export type ExperimentLibrary={schema:typeof LIBRARY_SCHEMA;revision:number;entries:Entry[]};
const bytes=(s:string)=>new TextEncoder().encode(s).length;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,expected:string[])=>Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const validName=(v:unknown):v is string=>typeof v==="string"&&v.length>=1&&v.length<=80&&v===v.trim()&&!/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(v);
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const validDate=(v:unknown):v is string=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export function emptyExperimentLibrary():ExperimentLibrary{return {schema:LIBRARY_SCHEMA,revision:0,entries:[]};}
/** Validate the bounded archive envelope independently of current benchmark
 * compatibility. Old checkpoint payloads remain exportable and removable. */
export function parseExperimentLibrary(raw:unknown):ExperimentLibrary{
 if(!record(raw)||!keys(raw,["schema","revision","entries"])||raw.schema!==LIBRARY_SCHEMA||
 typeof raw.revision!=="number"||!Number.isSafeInteger(raw.revision)||raw.revision<0||
 !Array.isArray(raw.entries)||raw.entries.length>MAX_LIBRARY_ENTRIES)throw Error("Invalid library");
 const ids=new Set<string>();let total=0;
 const entries=raw.entries.map(e=>{
   if(!record(e)||!keys(e,["id","name","savedAt","checkpointJson"])||!validId(e.id)||ids.has(e.id)||!validName(e.name)||!validDate(e.savedAt)||typeof e.checkpointJson!=="string"||!e.checkpointJson.length)throw Error("Invalid library entry");
   const size=bytes(e.checkpointJson);total+=size;
   if(size>MAX_CHECKPOINT_BYTES||total>MAX_LIBRARY_BYTES)throw Error("Library limit");
   ids.add(e.id);
   return {id:e.id,name:e.name,savedAt:e.savedAt,checkpointJson:e.checkpointJson};
 });
 return {schema:LIBRARY_SCHEMA,revision:raw.revision,entries};
}
export function createExperimentLibraryEntry(id:string,name:string,savedAt:string,checkpoint:ExperimentCheckpoint,manifest:Manifest):Entry{
 const parsed=parseExperimentCheckpoint(checkpoint,manifest);
 const entry={id,name:name.trim(),savedAt,checkpointJson:JSON.stringify(parsed)};
 return parseExperimentLibrary({schema:LIBRARY_SCHEMA,revision:1,entries:[entry]}).entries[0];
}
export type LibraryMutation={action:"save";entry:Entry;replaceId?:string}|{action:"delete";id:string};
export function mutateExperimentLibrary(raw:unknown,expectedRevision:number,mutation:LibraryMutation):ExperimentLibrary{
 const current=parseExperimentLibrary(raw);
 if(current.revision!==expectedRevision||current.revision===Number.MAX_SAFE_INTEGER)throw Error("Library changed; refresh");
 let entries:Entry[];
 if(mutation.action==="delete"){
   if(!current.entries.some(e=>e.id===mutation.id))throw Error("Missing entry");
   entries=current.entries.filter(e=>e.id!==mutation.id);
 }else if(mutation.action==="save"){
   const entry=mutation.entry;
   if(mutation.replaceId!==undefined){
     if(entry.id!==mutation.replaceId||!current.entries.some(e=>e.id===entry.id))throw Error("Missing replacement");
     entries=current.entries.map(e=>e.id===entry.id?entry:e);
   }else{
     if(current.entries.some(e=>e.id===entry.id))throw Error("Duplicate entry");
     entries=[...current.entries,entry];
   }
 }else throw Error("Invalid mutation");
 return parseExperimentLibrary({schema:LIBRARY_SCHEMA,revision:current.revision+1,entries});
}
const DATABASE="financeos-experiment-library",STORE="library",KEY="archive";
async function openLibrary():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
   const request=indexedDB.open(DATABASE,1);
   let failed=false;
   request.onupgradeneeded=()=>{request.result.createObjectStore(STORE);};
   request.onerror=()=>{failed=true;reject(Error("Local library unavailable"));};
   request.onblocked=()=>{failed=true;reject(Error("Local library blocked"));};
   request.onsuccess=()=>{const db=request.result;if(failed){db.close();return;}db.onversionchange=()=>db.close();resolve(db);};
 });
}
/** A single readwrite transaction performs revision comparison and replacement.
 * No successful UI state before transaction completion. Storage failures do
 * not erase existing data. The revision is not cryptographic authentication. */
async function transact(mutation?:{expectedRevision:number;change:LibraryMutation}):Promise<ExperimentLibrary>{
 const db=await openLibrary();
 try{
   return await new Promise((resolve,reject)=>{
     const tx=db.transaction(STORE,mutation?"readwrite":"readonly"),store=tx.objectStore(STORE);
     let result:ExperimentLibrary|undefined,error:unknown;
     tx.onabort=()=>reject(error??Error("Local library transaction aborted"));
     tx.onerror=()=>reject(error??Error("Local library transaction failed"));
     tx.oncomplete=()=>result?resolve(result):reject(Error("Missing library result"));
     const req=store.get(KEY);
     req.onsuccess=()=>{
       try{
         const current=req.result===undefined?emptyExperimentLibrary():parseExperimentLibrary(req.result);
         result=mutation?mutateExperimentLibrary(current,mutation.expectedRevision,mutation.change):current;
         if(mutation)store.put(result,KEY);
       }catch(e){error=e;tx.abort();}
     };
   });
 }finally{db.close();}
}
export function readExperimentLibrary(){return transact();}
export function writeExperimentLibrary(expectedRevision:number,change:LibraryMutation){return transact({expectedRevision,change});}
