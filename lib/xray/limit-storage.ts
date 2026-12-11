/** Shared persistence contract for the three X-Ray limit editors.
 * Invalid or unreadable records are not an empty rule set. Keep their bytes
 * intact until the user deliberately restores an already validated backup. */
const UNAVAILABLE = "__financeos_xray_limits_unavailable__";
export function createXRayLimitsStorage<T>(key:string,eventName:string,normalize:(input:unknown)=>T[]){
  function parse(raw:string):T[]{
    if(raw===UNAVAILABLE)throw Error("Úložiště X-Ray limitů není dostupné. Zkus načtení znovu.");
    try{
      const input:unknown=JSON.parse(raw);
      const limits=normalize(input);
      if(!Array.isArray(input)||limits.length!==input.length)throw Error("Invalid limit records");
      return limits;
    }catch{
      throw Error("Uložené X-Ray limity nelze bezpečně načíst. Původní data zůstala zachována.");
    }
  }
  function read(){
    if(typeof window==="undefined")return "[]";
    try{return window.localStorage.getItem(key)??"[]";}catch{return UNAVAILABLE;}
  }
  function retry(){
    if(typeof window!=="undefined")window.dispatchEvent(new Event(eventName));
  }
  function subscribe(callback:()=>void){
    const onStorage=(event:StorageEvent)=>{if(event.key===key||event.key===null)callback();};
    window.addEventListener("storage",onStorage);window.addEventListener(eventName,callback);
    return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(eventName,callback);};
  }
  function write(limits:T[],expectedRaw:string|undefined,restore:boolean){
    if(typeof window==="undefined")throw Error("Úložiště X-Ray limitů není dostupné.");
    const current=read();
    if(current===UNAVAILABLE)throw Error("Úložiště X-Ray limitů není dostupné. Zkus načtení znovu.");
    if(expectedRaw!==undefined&&current!==expectedRaw)
      throw Error("X-Ray limity se mezitím změnily. Načti je znovu před další úpravou.");
    if(!restore)parse(current);
    const next=JSON.stringify(parse(JSON.stringify(limits)));
    // Best-effort stale-tab protection. LocalStorage has no atomic compare-and-set.
    try{window.localStorage.setItem(key,next);}
    catch{throw Error("X-Ray limity se nepodařilo uložit. Původní data zůstala zachována.");}
    retry();
  }
  return {parse,read,subscribe,retry,server:()=>"[]",
    save:(limits:T[],expectedRaw?:string)=>write(limits,expectedRaw,false),
    restore:(expectedRaw:string,limits:T[])=>write(limits,expectedRaw,true)};
}
