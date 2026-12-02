export const VIEW_KEY="financeos.holdings.views.v1";
const EVENT="financeos:holdings-views";
export const VIEW_SORTS=["value-desc","value-asc","pnl-desc","pnl-asc","name","name-desc"] as const;
export const VIEW_PERFORMANCE=["all","positive","negative","unknown"] as const;
export const VIEW_GROUPS=["none","provider","assetClass"] as const;
export const VIEW_DISPLAYS=["table","cards"] as const;
export type HoldingView={name:string;query:string;provider:string;assetClass:string;performance:typeof VIEW_PERFORMANCE[number];sort:typeof VIEW_SORTS[number];groupMode:typeof VIEW_GROUPS[number];display:typeof VIEW_DISPLAYS[number]};
export const MAX_VIEWS=20;
export const viewKey=(name:string)=>name.trim().normalize("NFC").toLocaleLowerCase("cs-CZ");
const field=(v:unknown,fallback:string,max:number)=>typeof v==="string"&&v.length<=max?v:fallback;
function choice<T extends string>(v:unknown,allowed:readonly T[],fallback:T):T{return typeof v==="string"&&allowed.includes(v as T)?v as T:fallback;}
export function normalizeHoldingViews(input:unknown):HoldingView[]{
 if(!Array.isArray(input))return [];
 const map=new Map<string,HoldingView>();
 for(const item of input){
   if(!item||typeof item!=="object")continue;
   const v=item as Record<string,unknown>,name=field(v.name,"",80).trim();
   if(!name)continue;
   const key=viewKey(name);
   if(map.has(key)||map.size>=MAX_VIEWS)continue;
   map.set(key,{name,query:field(v.query,"",300),provider:field(v.provider,"all",200)||"all",assetClass:field(v.assetClass,"all",200)||"all",performance:choice(v.performance,VIEW_PERFORMANCE,"all"),sort:choice(v.sort,VIEW_SORTS,"value-desc"),groupMode:choice(v.groupMode,VIEW_GROUPS,"none"),display:choice(v.display,VIEW_DISPLAYS,"table")});
 }
 return [...map.values()];
}
export function parseHoldingViews(raw:string){try{return normalizeHoldingViews(JSON.parse(raw));}catch{return [];}}
export function upsertHoldingView(views:HoldingView[],view:HoldingView):HoldingView[]{
 const validated=normalizeHoldingViews([view])[0];if(!validated)return views;
 const index=views.findIndex(v=>viewKey(v.name)===viewKey(validated.name));
 if(index<0&&views.length>=MAX_VIEWS)return views;
 return normalizeHoldingViews(index<0?[...views,validated]:views.map((v,i)=>i===index?validated:v));
}
let fallback="[]",sessionOnly=false;
export function serverHoldingViews(){return "[]";}
export function readHoldingViews(){
 if(typeof window==="undefined")return "[]";
 if(sessionOnly)return fallback;
 try{return window.localStorage.getItem(VIEW_KEY)??"[]";}catch{return fallback;}
}
export function subscribeHoldingViews(callback:()=>void){
 const onStorage=(e:StorageEvent)=>{if(e.key===VIEW_KEY||e.key===null){sessionOnly=false;callback();}};
 window.addEventListener("storage",onStorage);window.addEventListener(EVENT,callback);
 return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,callback);};
}
export function saveHoldingViews(views:HoldingView[]){
 fallback=JSON.stringify(normalizeHoldingViews(views));
 try{window.localStorage.setItem(VIEW_KEY,fallback);sessionOnly=false;}catch{sessionOnly=true;}
 window.dispatchEvent(new Event(EVENT));
}
