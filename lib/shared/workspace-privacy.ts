/** A visual screen curtain, not authentication or data redaction. */
export const PRIVACY_KEY="financeos.workspace.privacy-curtain.v1";
export const PRIVACY_ATTRIBUTE="data-finance-privacy";
const EVENT="financeos:privacy-curtain";
let fallback=false,sessionOnly=false;
export function normalizePrivacy(value:unknown){return value==="on";}
export function serverPrivacy(){return false;}
export function readPrivacy(){
 if(typeof window==="undefined")return serverPrivacy();
 if(sessionOnly)return fallback;
 try{return normalizePrivacy(window.localStorage.getItem(PRIVACY_KEY));}
 catch{return fallback;}
}
function applyPrivacy(value:boolean){
 document.documentElement.setAttribute(PRIVACY_ATTRIBUTE,value?"on":"off");
}
export function subscribePrivacy(callback:()=>void){
 const update=()=>{applyPrivacy(readPrivacy());callback();};
 const onStorage=(event:StorageEvent)=>{
   if(event.key===PRIVACY_KEY||event.key===null){sessionOnly=false;update();}
 };
 window.addEventListener("storage",onStorage);
 window.addEventListener(EVENT,update);
 // Reconcile changes between the pre-paint bootstrap and hydration.
 update();
 return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,update);};
}
export function writePrivacy(value:boolean){
 fallback=value;
 try{window.localStorage.setItem(PRIVACY_KEY,value?"on":"off");sessionOnly=false;}
 catch{sessionOnly=true;}
 applyPrivacy(value);
 window.dispatchEvent(new Event(EVENT));
}
// Fixed script, no user data. Runs in head before the workspace can paint.
// If storage is unavailable, the in-session curtain remains usable.
export const PRIVACY_BOOTSTRAP=`try{document.documentElement.setAttribute(${JSON.stringify(PRIVACY_ATTRIBUTE)},localStorage.getItem(${JSON.stringify(PRIVACY_KEY)})==="on"?"on":"off")}catch{}`;
