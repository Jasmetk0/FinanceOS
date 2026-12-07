export const MODEL_INVENTORY_SCHEMA="financeos-model-inventory-v1" as const;
export type InstalledModel={name:string;digest:string;sizeBytes:number};
export type ModelInventory={schema:typeof MODEL_INVENTORY_SCHEMA;models:InstalledModel[];excludedCount:number};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
export function inventoryModelName(v:unknown):v is string{
 return typeof v==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}(:[a-zA-Z0-9][a-zA-Z0-9._-]{0,79})?$/.test(v)&&!/cloud|remote/i.test(v);
}
const digest=(v:unknown):v is string=>typeof v==="string"&&/^(?:sha256:)?[a-f0-9]{64}$/.test(v);
const size=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
export function parseModelInventory(raw:unknown):ModelInventory|null{
 if(!record(raw)||Object.keys(raw).length!==3||raw.schema!==MODEL_INVENTORY_SCHEMA||!Array.isArray(raw.models)||raw.models.length>128||typeof raw.excludedCount!=="number"||!Number.isSafeInteger(raw.excludedCount)||raw.excludedCount<0||raw.excludedCount+raw.models.length>128)return null;
 const names=new Set<string>(),models:InstalledModel[]=[];
 for(const m of raw.models){
   if(!record(m)||Object.keys(m).length!==3||!inventoryModelName(m.name)||!digest(m.digest)||!size(m.sizeBytes)||names.has(m.name))return null;
   names.add(m.name);models.push({name:m.name,digest:m.digest,sizeBytes:m.sizeBytes});
 }
 return {schema:MODEL_INVENTORY_SCHEMA,models,excludedCount:raw.excludedCount};
}
