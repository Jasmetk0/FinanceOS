export const HOLDING_COLUMNS = ["account","assetClass","quantity","value","share","pnl"] as const;
export type HoldingColumn = typeof HOLDING_COLUMNS[number];
const KEY="financeos.holdings.columns.v1";
const EVENT="financeos:holdings-columns";
const DEFAULT=JSON.stringify(HOLDING_COLUMNS);
let fallback=DEFAULT;
let sessionOnly=false;
export function parseHoldingColumns(raw:string):HoldingColumn[]{
  try {
    const value:unknown=JSON.parse(raw);
    if(!Array.isArray(value))return [...HOLDING_COLUMNS];
    return HOLDING_COLUMNS.filter(id=>value.includes(id));
  }catch{return [...HOLDING_COLUMNS];}
}
export function serverHoldingColumns(){return DEFAULT;}
export function readHoldingColumns(){
  if(typeof window==="undefined")return DEFAULT;
  if(sessionOnly)return fallback;
  try{return window.localStorage.getItem(KEY)??DEFAULT;}catch{return fallback;}
}
export function subscribeHoldingColumns(callback:()=>void){
  const onStorage=(event:StorageEvent)=>{if(event.key===KEY||event.key===null){sessionOnly=false;callback();}};
  window.addEventListener("storage",onStorage);
  window.addEventListener(EVENT,callback);
  return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,callback);};
}
export function saveHoldingColumns(columns:HoldingColumn[]){
  fallback=JSON.stringify(parseHoldingColumns(JSON.stringify(columns)));
  try{window.localStorage.setItem(KEY,fallback);sessionOnly=false;}catch{sessionOnly=true;}
  window.dispatchEvent(new Event(EVENT));
}
