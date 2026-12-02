export const FAVORITES_KEY="financeos.workspace.favorites.v1";
export const MAX_FAVORITES=8;
const EVENT="financeos:workspace-favorites";
export function normalizeFavorites(value:unknown,allowed:readonly string[]):string[]{
 if(!Array.isArray(value))return [];
 const valid=new Set(allowed),result=new Set<string>();
 for(const item of value){
   if(typeof item==="string"&&valid.has(item))result.add(item);
   if(result.size>=MAX_FAVORITES)break;
 }
 return [...result];
}
export function parseFavorites(raw:string,allowed:readonly string[]){
 try{return normalizeFavorites(JSON.parse(raw),allowed);}catch{return [];}
}
export function toggleFavorite(current:readonly string[],href:string,allowed:readonly string[]){
 const safe=normalizeFavorites(current,allowed);
 if(!allowed.includes(href))return safe;
 if(safe.includes(href))return safe.filter(item=>item!==href);
 return safe.length<MAX_FAVORITES?[...safe,href]:safe;
}
let fallback="[]",sessionOnly=false;
export function serverFavorites(){return "[]";}
export function readFavorites(){
 if(typeof window==="undefined")return serverFavorites();
 if(sessionOnly)return fallback;
 try{return window.localStorage.getItem(FAVORITES_KEY)??"[]";}catch{return fallback;}
}
export function subscribeFavorites(callback:()=>void){
 const onStorage=(event:StorageEvent)=>{if(event.key===FAVORITES_KEY||event.key===null){sessionOnly=false;callback();}};
 window.addEventListener("storage",onStorage);window.addEventListener(EVENT,callback);
 return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,callback);};
}
export function saveFavorites(value:readonly string[],allowed:readonly string[]){
 fallback=JSON.stringify(normalizeFavorites(value,allowed));
 try{window.localStorage.setItem(FAVORITES_KEY,fallback);sessionOnly=false;}catch{sessionOnly=true;}
 window.dispatchEvent(new Event(EVENT));
}

/** Move a favorite exactly one slot; preserve the allowlist and cap. */
export function moveFavorite(current:readonly string[],href:string,direction:-1|1,allowed:readonly string[]){
 const safe=normalizeFavorites(current,allowed);
 const index=safe.indexOf(href);
 if(index<0||(direction!==-1&&direction!==1))return safe;
 const next=index+direction;
 if(next<0||next>=safe.length)return safe;
 [safe[index],safe[next]]=[safe[next],safe[index]];
 return safe;
}
type ShortcutKey={code:string;altKey:boolean;shiftKey:boolean;ctrlKey:boolean;metaKey:boolean;repeat:boolean;isComposing:boolean;defaultPrevented:boolean};
/** Physical top-row digits work on Czech keyboards even when Shift changes key text.
 * Do not use Ctrl+Alt (AltGr), browser tab shortcuts, or single-letter keys. */
export function favoriteShortcutIndex(event:ShortcutKey):number|null{
 if(event.defaultPrevented||event.repeat||event.isComposing||!event.altKey||!event.shiftKey||event.ctrlKey||event.metaKey)return null;
 const match=/^Digit([1-8])$/.exec(event.code);
 return match?Number(match[1])-1:null;
}
