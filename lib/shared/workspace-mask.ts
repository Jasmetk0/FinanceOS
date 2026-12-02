/** Visual dashboard masking; independent from the full screen curtain. */
export const MASK_KEY="financeos.workspace.mask.v1";
export const MASK_ATTRIBUTE="data-finance-mask";
const EVENT="financeos:workspace-mask";
let fallback=false,sessionOnly=false;
export function normalizeMask(value:unknown){return value==="on";}
export function serverMask(){return false;}
export function readMask(){
 if(typeof window==="undefined")return serverMask();
 if(sessionOnly)return fallback;
 try{return normalizeMask(window.localStorage.getItem(MASK_KEY));}
 catch{return fallback;}
}
function apply(value:boolean){
 document.documentElement.setAttribute(MASK_ATTRIBUTE,value?"on":"off");
}
export function subscribeMask(callback:()=>void){
 const update=()=>{apply(readMask());callback();};
 const onStorage=(event:StorageEvent)=>{
   if(event.key===MASK_KEY||event.key===null){sessionOnly=false;update();}
 };
 window.addEventListener("storage",onStorage);
 window.addEventListener(EVENT,update);
 update();
 return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,update);};
}
export function writeMask(value:boolean){
 fallback=value;
 try{window.localStorage.setItem(MASK_KEY,value?"on":"off");sessionOnly=false;}
 catch{sessionOnly=true;}
 apply(value);
 window.dispatchEvent(new Event(EVENT));
}
export const MASK_BOOTSTRAP=`try{document.documentElement.setAttribute(${JSON.stringify(MASK_ATTRIBUTE)},localStorage.getItem(${JSON.stringify(MASK_KEY)})==="on"?"on":"off")}catch{}`;
