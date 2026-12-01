export const THEME_KEY="financeos.workspace.theme.v1";
export const THEME_ATTRIBUTE="data-finance-theme";
export const WORKSPACE_THEMES=["studio","oled","light-preview"] as const;
export type WorkspaceTheme=typeof WORKSPACE_THEMES[number];
const EVENT="financeos:workspace-theme";
let fallback:WorkspaceTheme="studio",sessionOnly=false;
export function normalizeTheme(value:unknown):WorkspaceTheme{return value==="oled"||value==="light-preview"?value:"studio";}
export function serverTheme():WorkspaceTheme{return "studio";}
export function readTheme():WorkspaceTheme{
 if(typeof window==="undefined")return serverTheme();
 if(sessionOnly)return fallback;
 try{return normalizeTheme(window.localStorage.getItem(THEME_KEY));}catch{return fallback;}
}
function apply(value:WorkspaceTheme){document.documentElement.setAttribute(THEME_ATTRIBUTE,value);}
export function subscribeTheme(callback:()=>void){
 const update=()=>{apply(readTheme());callback();};
 const onStorage=(event:StorageEvent)=>{if(event.key===THEME_KEY||event.key===null){sessionOnly=false;update();}};
 window.addEventListener("storage",onStorage);window.addEventListener(EVENT,update);
 update();
 return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,update);};
}
export function writeTheme(value:WorkspaceTheme){
 fallback=normalizeTheme(value);
 try{window.localStorage.setItem(THEME_KEY,fallback);sessionOnly=false;}catch{sessionOnly=true;}
 apply(fallback);window.dispatchEvent(new Event(EVENT));
}
export const THEME_BOOTSTRAP=`try{document.documentElement.setAttribute(${JSON.stringify(THEME_ATTRIBUTE)},((v)=>v==="oled"||v==="light-preview"?v:"studio")(localStorage.getItem(${JSON.stringify(THEME_KEY)})))}catch{}`;
