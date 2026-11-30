export type DcaFrequency = "daily" | "weekly" | "monthly";
export type DcaPhase = {assetId:string;label:string;start:string;frequency:DcaFrequency;amountCzk:number};
export type DcaPurchaseMonth = {assetId:string;month:string;buyCount:number;knownCzk:number;unpricedCount:number};
export type DcaEvidence = {asOf:string;firstYear:number;lastYear:number;assets:{assetId:string;label:string}[];months:DcaPurchaseMonth[];unassignedOrUndatedCount:number};
const DAY=86400000;
const KEY="financeos.dca.phases.v1", EVENT="financeos:dca-phases";
let fallback="[]",sessionOnly=false;
function dateMs(value:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<"1900-01-01"||value>"2200-12-31")return NaN;
  const ms=Date.parse(value+"T00:00:00Z");
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value?ms:NaN;
}
export function normalizeDcaPhases(input:unknown):DcaPhase[]{
  if(!Array.isArray(input))return [];
  const result=new Map<string,DcaPhase>();
  for(const item of input){
    if(!item||typeof item!=="object")continue;
    const {assetId,label,start,frequency,amountCzk}=item as Record<string,unknown>;
    if(typeof assetId!=="string"||!assetId.trim()||assetId.length>512||typeof start!=="string"||
      !Number.isFinite(dateMs(start))||(frequency!=="daily"&&frequency!=="weekly"&&frequency!=="monthly")||
      typeof amountCzk!=="number"||!Number.isFinite(amountCzk)||amountCzk<0||amountCzk>100000000)continue;
    const phase:DcaPhase={assetId,label:typeof label==="string"?label.slice(0,200):assetId,start,frequency,amountCzk:Math.round(amountCzk*100)/100};
    result.set(JSON.stringify([assetId,start]),phase);
    if(result.size>=500)break;
  }
  return [...result.values()].sort((a,b)=>a.assetId.localeCompare(b.assetId)||a.start.localeCompare(b.start));
}
export function parseDcaPhases(raw:string){try{return normalizeDcaPhases(JSON.parse(raw));}catch{return [];}}
export function serverDcaPhases(){return "[]";}
export function readDcaPhases(){
  if(typeof window==="undefined")return "[]";
  if(sessionOnly)return fallback;
  try{return window.localStorage.getItem(KEY)??"[]";}catch{return fallback;}
}
export function subscribeDcaPhases(callback:()=>void){
  const onStorage=(e:StorageEvent)=>{if(e.key===KEY||e.key===null){sessionOnly=false;callback();}};
  window.addEventListener("storage",onStorage);window.addEventListener(EVENT,callback);
  return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,callback);};
}
export function saveDcaPhases(phases:DcaPhase[]){
  fallback=JSON.stringify(normalizeDcaPhases(phases));
  try{window.localStorage.setItem(KEY,fallback);sessionOnly=false;}catch{sessionOnly=true;}
  window.dispatchEvent(new Event(EVENT));
}

/** Count dates in a half-open interval within one calendar month.
 * Each new phase anchors its own schedule. Monthly dates clamp to month-end. */
function countOccurrences(phase:DcaPhase,lo:number,hi:number,year:number,month:number){
  if(hi<=lo||phase.amountCzk===0)return 0;
  const anchor=dateMs(phase.start);
  if(phase.frequency==="monthly"){
    const day=Math.min(new Date(anchor).getUTCDate(),new Date(Date.UTC(year,month+1,0)).getUTCDate());
    const due=Date.UTC(year,month,day);
    return due>=lo&&due<hi?1:0;
  }
  const step=(phase.frequency==="daily"?1:7)*DAY;
  const first=anchor+Math.max(0,Math.ceil((lo-anchor)/step))*step;
  return first<hi?Math.floor((hi-1-first)/step)+1:0;
}
export function dcaCalendar(phases:readonly DcaPhase[],assetId:string,year:number,asOf:string,purchases:readonly DcaPurchaseMonth[]){
  if(!Number.isInteger(year)||year<1900||year>2200||!Number.isFinite(dateMs(asOf)))throw Error("Invalid DCA calendar");
  const ordered=normalizeDcaPhases(phases).filter(p=>p.assetId===assetId);
  const observed=new Map(purchases.filter(p=>p.assetId===assetId).map(p=>[p.month,p]));
  const cutoff=dateMs(asOf)+DAY;
  return Array.from({length:12},(_,month)=>{
    const start=Date.UTC(year,month,1),end=Date.UTC(year,month+1,1);
    const key=new Date(start).toISOString().slice(0,7);
    let plannedCents=0,dueCents=0;
    for(let i=0;i<ordered.length;i++){
      const phase=ordered[i],lo=Math.max(start,dateMs(phase.start));
      const hi=Math.min(end,i+1<ordered.length?dateMs(ordered[i+1].start):end);
      const cents=Math.round(phase.amountCzk*100);
      plannedCents+=cents*countOccurrences(phase,lo,hi,year,month);
      dueCents+=cents*countOccurrences(phase,lo,Math.min(hi,cutoff),year,month);
    }
    const evidence=observed.get(key);
    const recordedCzk=evidence&&evidence.buyCount>evidence.unpricedCount?evidence.knownCzk:null;
    return {month:key,plannedCzk:plannedCents/100,dueCzk:dueCents/100,recordedCzk,
      buyCount:evidence?.buyCount??0,unpricedCount:evidence?.unpricedCount??0,
      differenceCzk:recordedCzk===null?null:recordedCzk-dueCents/100};
  });
}
