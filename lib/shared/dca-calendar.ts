import {availableCzechAnnualCpi} from "./czech-annual-cpi.ts";
export type LiveCpiSource = {kind:"czso-annual-cpi-live";year:number;observedRatePct:number;selection:"CEN0101HT01";updated:string;verifiedAt:string};
export type DcaIndexationSource = {kind:"manual"} | {kind:"czso-annual-cpi";year:number;snapshot:"2020-2025"} | LiveCpiSource;

/** Local evidence, not a signature from ČSÚ. Revisions after the recorded
 * observation must not silently change a previously saved calculation. */
export function normalizeLiveCpiSource(input:unknown,asOf:string,ratePct:number):LiveCpiSource|null{
  if(!input||typeof input!=="object"||Array.isArray(input)||!Number.isFinite(dateMs(asOf)))return null;
  const s=input as Record<string,unknown>;
  const canonicalTime=(value:unknown):value is string=>typeof value==="string"&&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&
    Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
  if(Object.keys(s).length!==6||s.kind!=="czso-annual-cpi-live"||s.selection!=="CEN0101HT01"||
     typeof s.year!=="number"||!Number.isInteger(s.year)||s.year<1997||
     typeof s.observedRatePct!=="number"||!Number.isFinite(s.observedRatePct)||s.observedRatePct!==ratePct||
     ratePct< -50||ratePct>100||Math.abs(ratePct*10-Math.round(ratePct*10))>1e-8||
     !canonicalTime(s.updated)||!canonicalTime(s.verifiedAt)||s.updated>s.verifiedAt||
     s.verifiedAt.slice(0,10)>asOf||s.year>=Number(s.updated.slice(0,4)))return null;
  return {kind:"czso-annual-cpi-live",year:s.year,observedRatePct:s.observedRatePct,selection:"CEN0101HT01",updated:s.updated,verifiedAt:s.verifiedAt};
}
export type DcaIndexation = {baseStart:string;baseAmountCzk:number;ratePct:number;roundToCzk:number;asOf:string;source:DcaIndexationSource};
export type DcaFrequency = "daily" | "weekly" | "monthly";
export type DcaPhase = {assetId:string;label:string;start:string;frequency:DcaFrequency;amountCzk:number;indexation?:DcaIndexation};
export type DcaPurchaseMonth = {assetId:string;month:string;buyCount:number;knownCzk:number;unpricedCount:number};
export type DcaEvidence = {asOf:string;firstYear:number;lastYear:number;assets:{assetId:string;label:string}[];months:DcaPurchaseMonth[];unassignedOrUndatedCount:number};
const DAY=86400000;
// Conservative limit: leave a bit of headroom below MAX_SAFE_INTEGER
// so conversion between integer haléře and public CZK numbers preserves
// cent resolution. Scenario rates remain floating-point approximations.
export const DCA_MAX_PROJECTION_CENTS=2**52-1;
function safeProjectionCents(n:number){return Number.isSafeInteger(n)&&Math.abs(n)<=DCA_MAX_PROJECTION_CENTS&&Math.round(n/100*100)===n;}
const KEY="financeos.dca.phases.v1", EVENT="financeos:dca-phases";
let fallback="[]",sessionOnly=false;
function dateMs(value:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<"1900-01-01"||value>"2200-12-31")return NaN;
  const ms=Date.parse(value+"T00:00:00Z");
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value?ms:NaN;
}
/** Validate historical arithmetic without requiring the original base
 * phase still to exist (it may later be edited or deleted). */
function normalizedIndexation(raw:unknown,start:string,amountCzk:number):DcaIndexation|null{
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
  const r=raw as Record<string,unknown>;
  const {baseStart,baseAmountCzk,ratePct,roundToCzk,asOf,source}=r;
  if(Object.keys(r).length!==6||typeof baseStart!=="string"||!Number.isFinite(dateMs(baseStart))||baseStart>=start||
     typeof asOf!=="string"||!Number.isFinite(dateMs(asOf))||asOf>=start||
     typeof baseAmountCzk!=="number"||!Number.isFinite(baseAmountCzk)||baseAmountCzk<=0||baseAmountCzk>100000000||
     Math.round(baseAmountCzk*100)/100!==baseAmountCzk||
     typeof ratePct!=="number"||!Number.isFinite(ratePct)||ratePct< -50||ratePct>100||
     typeof roundToCzk!=="number"||![0.01,1,5,10,50,100].includes(roundToCzk)||
     !source||typeof source!=="object"||Array.isArray(source))return null;
  const s=source as Record<string,unknown>;
  let normalizedSource:DcaIndexationSource;
  if(s.kind==="manual"&&Object.keys(s).length===1)normalizedSource={kind:"manual"};
  else if(s.kind==="czso-annual-cpi"&&Object.keys(s).length===3&&s.snapshot==="2020-2025"&&typeof s.year==="number"&&
      availableCzechAnnualCpi(asOf).some(row=>row.year===s.year&&row.ratePct===ratePct))
    normalizedSource={kind:"czso-annual-cpi",year:s.year,snapshot:"2020-2025"};
  else if(s.kind==="czso-annual-cpi-live"){
    const live=normalizeLiveCpiSource(s,asOf,ratePct);if(!live)return null;
    normalizedSource=live;
  }else return null;
  const expected=Math.round(Math.round(baseAmountCzk*(1+ratePct/100)/roundToCzk)*roundToCzk*100)/100;
  if(expected!==amountCzk||expected<=0||expected>100000000)return null;
  return {baseStart,baseAmountCzk,ratePct,roundToCzk,asOf,source:normalizedSource};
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
    if(Object.hasOwn(item,"indexation")){
      const metadata=normalizedIndexation((item as Record<string,unknown>).indexation,start,phase.amountCzk);
      if(!metadata)continue;
      phase.indexation=metadata;
    }
    result.set(JSON.stringify([assetId,start]),phase);
    if(result.size>=500)break;
  }
  return [...result.values()].sort((a,b)=>a.assetId.localeCompare(b.assetId)||a.start.localeCompare(b.start));
}
/** Calendar navigation may extend beyond the loaded purchase history.
 * Keep the selected year available if a phase is subsequently removed.
 * This only constructs navigation options, never invents historical evidence. */
export function dcaCalendarYears(phases:readonly DcaPhase[],evidence:Pick<DcaEvidence,"asOf"|"firstYear"|"lastYear">,horizon:number,selectedYear:number){
  if(!Number.isFinite(dateMs(evidence.asOf))||!Number.isInteger(evidence.firstYear)||!Number.isInteger(evidence.lastYear)||
     evidence.firstYear>evidence.lastYear||!Number.isInteger(horizon)||horizon<1||horizon>30)
    throw new RangeError("Invalid DCA navigation");
  const current=Number(evidence.asOf.slice(0,4));
  const candidates=[evidence.firstYear,evidence.lastYear,current,current+horizon-1,
    ...normalizeDcaPhases(phases).map(p=>Number(p.start.slice(0,4)))];
  if(Number.isInteger(selectedYear)&&selectedYear>=1900&&selectedYear<=2200)candidates.push(selectedYear);
  const first=Math.max(1900,Math.min(...candidates));
  const last=Math.min(2200,Math.max(...candidates));
  return Array.from({length:last-first+1},(_,i)=>first+i);
}
/** Loaded history is bounded by the query's first year and as-of date.
 * A covered year does not imply the transaction ledger is complete. */
export function dcaEvidenceYearStatus(evidence:Pick<DcaEvidence,"asOf"|"firstYear">,year:number){
  if(!Number.isFinite(dateMs(evidence.asOf))||!Number.isInteger(evidence.firstYear)||
     !Number.isInteger(year)||year<1900||year>2200)throw new RangeError("Invalid DCA evidence year");
  const current=Number(evidence.asOf.slice(0,4));
  return year>current?"future" as const:year<evidence.firstYear?"outside" as const:year===current?"partial" as const:"loaded" as const;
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


/** Summary only includes explicitly planned instruments; it does not allocate
 * unassigned purchases or treat absent evidence as a zero purchase. */
export function summarizeDcaPlans(phases:readonly DcaPhase[],year:number,asOf:string,purchases:readonly DcaPurchaseMonth[]){
  const normalized=normalizeDcaPhases(phases);
  const byAsset=new Map<string,DcaPhase[]>();
  const evidenceByAsset=new Map<string,DcaPurchaseMonth[]>();
  for(const phase of normalized){
    const list=byAsset.get(phase.assetId)??[];
    list.push(phase);byAsset.set(phase.assetId,list);
  }
  for(const row of purchases){
    if(!byAsset.has(row.assetId))continue;
    const list=evidenceByAsset.get(row.assetId)??[];
    list.push(row);evidenceByAsset.set(row.assetId,list);
  }
  const assets=[...byAsset.entries()].map(([assetId,assetPhases])=>{
    const calendar=dcaCalendar(assetPhases,assetId,year,asOf,evidenceByAsset.get(assetId)??[]);
    const priced=calendar.filter(row=>row.recordedCzk!==null);
    return {assetId,label:assetPhases[assetPhases.length-1].label,calendar,
      plannedCzk:calendar.reduce((sum,row)=>sum+Math.round(row.plannedCzk*100),0)/100,
      dueCzk:calendar.reduce((sum,row)=>sum+Math.round(row.dueCzk*100),0)/100,
      recordedCzk:priced.length?priced.reduce((sum,row)=>sum+(row.recordedCzk??0),0):null,
      unpricedCount:calendar.reduce((sum,row)=>sum+row.unpricedCount,0),
      dueMonthsWithoutPricedEvidence:calendar.filter(row=>row.dueCzk>0&&row.recordedCzk===null).length};
  });
  const monthly=Array.from({length:12},(_,i)=>({
    month:String(year)+"-"+String(i+1).padStart(2,"0"),
    plannedCzk:assets.reduce((sum,a)=>sum+Math.round(a.calendar[i].plannedCzk*100),0)/100,
    dueCzk:assets.reduce((sum,a)=>sum+Math.round(a.calendar[i].dueCzk*100),0)/100,
  }));
  const known=assets.filter(a=>a.recordedCzk!==null);
  return {assets,monthly,
    plannedCzk:monthly.reduce((sum,r)=>sum+Math.round(r.plannedCzk*100),0)/100,
    dueCzk:monthly.reduce((sum,r)=>sum+Math.round(r.dueCzk*100),0)/100,
    recordedCzk:known.length?known.reduce((sum,a)=>sum+(a.recordedCzk??0),0):null,
    unpricedCount:assets.reduce((sum,a)=>sum+a.unpricedCount,0),
    dueMonthsWithoutPricedEvidence:assets.reduce((sum,a)=>sum+a.dueMonthsWithoutPricedEvidence,0)};
}

/** Explicit one-off future indexation. Never edits a saved phase or fetches
 * inflation automatically. A new phase deliberately has its own date anchor. */
export function previewDcaIndexation(phases:readonly DcaPhase[],assetId:string,start:string,asOf:string,inflationPct:number,roundToCzk:number,source?:DcaIndexationSource):DcaPhase|null{
  if(!Number.isFinite(dateMs(start))||!Number.isFinite(dateMs(asOf))||start<=asOf||
    !Number.isFinite(inflationPct)||inflationPct < -50||inflationPct>100||
    ![0.01,1,5,10,50,100].includes(roundToCzk))return null;
  const normalized=normalizeDcaPhases(phases);
  if(normalized.length>=500)return null;
  const existing=normalized.filter(p=>p.assetId===assetId);
  const latest=existing[existing.length-1];
  if(!latest||latest.start>=start||latest.amountCzk<=0)return null;
  const adjusted=latest.amountCzk*(1+inflationPct/100);
  const rounded=Math.round(Math.round(adjusted/roundToCzk)*roundToCzk*100)/100;
  if(rounded<=0||rounded>100000000)return null;
  const next:DcaPhase={assetId:latest.assetId,label:latest.label,frequency:latest.frequency,start,amountCzk:rounded};
  if(source){
    const metadata=normalizedIndexation({baseStart:latest.start,baseAmountCzk:latest.amountCzk,ratePct:inflationPct,roundToCzk,asOf,source},start,rounded);
    if(!metadata)return null;
    next.indexation=metadata;
  }
  return next;
}


/** Calendar-year projection of saved phases only. Includes the remaining
 * portion of the current UTC year, then full future years. No returns,
 * automatic indexation, assumed purchases or changes to the saved plan. */
export function projectDcaContributions(phases:readonly DcaPhase[],asOf:string,years:number){
  if(!Number.isFinite(dateMs(asOf))||!Number.isInteger(years)||years<1||years>30)
    throw new RangeError("Invalid DCA projection");
  const firstYear=Number(asOf.slice(0,4));
  if(firstYear+years-1>2200)throw new RangeError("DCA projection exceeds calendar range");
  const normalized=normalizeDcaPhases(phases);
  let cumulativeCents=0;
  return Array.from({length:years},(_,i)=>{
    const year=firstYear+i;
    const summary=summarizeDcaPlans(normalized,year,asOf,[]);
    const annualCents=Math.round(summary.plannedCzk*100);
    const remainingCents=annualCents-Math.round(summary.dueCzk*100);
    cumulativeCents+=remainingCents;
    if(remainingCents<0||![annualCents,remainingCents,cumulativeCents].every(safeProjectionCents))
      throw new RangeError("DCA projection exceeds safe currency precision");
    return {year,annualCzk:annualCents/100,remainingCzk:remainingCents/100,
      cumulativeCzk:cumulativeCents/100};
  });
}


/** Hypothetical annual budget adjustment on top of the saved contribution
 * projection. The current calendar year stays unchanged; every following
 * January compounds the scenario factor. Round the annual total, not each
 * order. Never generate or save phases, or assume investment returns. */
export function compareDcaBudgetGrowth(
  projection:readonly {year:number;remainingCzk:number}[],annualGrowthPct:number,
){
  if(!Number.isFinite(annualGrowthPct)||annualGrowthPct < -10||annualGrowthPct>10||
     projection.length<1||projection.length>30)return null;
  let baseCumulative=0,scenarioCumulative=0;
  const result=[];
  for(let i=0;i<projection.length;i++){
    const row=projection[i];
    if(!Number.isInteger(row.year)||row.year<1900||row.year>2200||
       (i>0&&row.year!==projection[i-1].year+1)||
       !Number.isFinite(row.remainingCzk)||row.remainingCzk<0)return null;
    const baseCents=Math.round(row.remainingCzk*100);
    const scenarioCents=Math.round(baseCents*(1+annualGrowthPct/100)**i);
    baseCumulative+=baseCents;
    scenarioCumulative+=scenarioCents;
    if(![baseCents,scenarioCents,baseCumulative,scenarioCumulative].every(safeProjectionCents))return null;
    result.push({year:row.year,baseCzk:baseCents/100,scenarioCzk:scenarioCents/100,
      baseCumulativeCzk:baseCumulative/100,scenarioCumulativeCzk:scenarioCumulative/100,
      differenceCzk:(scenarioCumulative-baseCumulative)/100});
  }
  return result;
}


/** Calendar-year purchasing-power model. Treat the first year as the
 * reference price level, and deflate each subsequent annual budget separately.
 * This intentionally does not approximate all contributions at the horizon
 * price level or claim an exact daily CPI series. */
export function compareDcaPurchasingPower(
  comparison:NonNullable<ReturnType<typeof compareDcaBudgetGrowth>>,
  inflationPct:number,
){
  if(!Number.isFinite(inflationPct)||inflationPct < -10||inflationPct>20||
     comparison.length<1||comparison.length>30)return null;
  let baseCumulative=0,scenarioCumulative=0;
  const result=[];
  for(let i=0;i<comparison.length;i++){
    const row=comparison[i];
    if(!Number.isInteger(row.year)||row.year<1900||row.year>2200||
       (i>0&&row.year!==comparison[i-1].year+1)||
       !Number.isFinite(row.baseCzk)||row.baseCzk<0||
       !Number.isFinite(row.scenarioCzk)||row.scenarioCzk<0)return null;
    const factor=(1+inflationPct/100)**i;
    const baseCents=Math.round(Math.round(row.baseCzk*100)/factor);
    const scenarioCents=Math.round(Math.round(row.scenarioCzk*100)/factor);
    baseCumulative+=baseCents;
    scenarioCumulative+=scenarioCents;
    if(![Math.round(row.baseCzk*100),Math.round(row.scenarioCzk*100),baseCents,scenarioCents,
         baseCumulative,scenarioCumulative].every(safeProjectionCents))return null;
    result.push({year:row.year,baseRealCzk:baseCents/100,scenarioRealCzk:scenarioCents/100,
      baseRealCumulativeCzk:baseCumulative/100,scenarioRealCumulativeCzk:scenarioCumulative/100,
      differenceRealCzk:(scenarioCumulative-baseCumulative)/100});
  }
  return result;
}


/** Czech spreadsheet-friendly export of aggregate scheduled contributions.
 * Only fixed headers, a validated date and numeric model output are included:
 * no instrument names, account identifiers, transactions or arbitrary text.
 * The assumptions accompany every row so filtering cannot detach them. */
export function exportDcaProjectionCsv(
  projection:ReturnType<typeof projectDcaContributions>,asOf:string,
  annualGrowthPct:number,inflationPct:number,
):string|null{
  if(!Number.isFinite(dateMs(asOf))||projection[0]?.year!==Number(asOf.slice(0,4)))return null;
  const nominal=compareDcaBudgetGrowth(projection,annualGrowthPct);
  const real=nominal?compareDcaPurchasingPower(nominal,inflationPct):null;
  if(!nominal||!real)return null;
  const money=(n:number)=>n.toFixed(2).replace(".",",");
  const rate=(n:number)=>String(n).replace(".",",");
  const header=[
    "datum_vyhledu_utc","cenovy_rok","rok","modelovy_rust_pct","modelova_inflace_pct",
    "celorocni_plan_czk","budouci_plan_czk","budouci_scenar_czk",
    "plan_kumulativne_czk","scenar_kumulativne_czk","rozdil_kumulativne_czk",
    "realny_plan_czk","realny_scenar_czk","realny_plan_kumulativne_czk",
    "realny_scenar_kumulativne_czk","realny_rozdil_kumulativne_czk",
  ];
  const lines=[header.join(";")];
  for(let i=0;i<projection.length;i++){
    const p=projection[i],n=nominal[i],r=real[i];
    if(!safeProjectionCents(Math.round(p.annualCzk*100))||p.annualCzk<p.remainingCzk||
       p.remainingCzk<0||!safeProjectionCents(Math.round(p.cumulativeCzk*100))||
       Math.round(p.cumulativeCzk*100)!==Math.round(n.baseCumulativeCzk*100))return null;
    lines.push([asOf,projection[0].year,p.year,rate(annualGrowthPct),rate(inflationPct),
      ...[p.annualCzk,n.baseCzk,n.scenarioCzk,n.baseCumulativeCzk,n.scenarioCumulativeCzk,n.differenceCzk,
        r.baseRealCzk,r.scenarioRealCzk,r.baseRealCumulativeCzk,r.scenarioRealCumulativeCzk,r.differenceRealCzk].map(money),
    ].join(";"));
  }
  return "\uFEFF"+lines.join("\r\n")+"\r\n";
}
