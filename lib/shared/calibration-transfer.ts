import {validateCorrelatedPortfolio,validateHistoricalSample,type HistoricalMonthlySample,type CorrelatedPortfolio} from "../simulator/risk.ts";
import {MIN_CALIBRATION_MONTHS,type calibrateHistoricalIndices} from "./historical-index-calibration.ts";
export const CALIBRATION_SESSION_KEY="financeos.historical-calibration-transfer.v1";
type Report=ReturnType<typeof calibrateHistoricalIndices>;
type Source={id:string;name:string;basis:string;source:string;lastUpdated:string|null;warning:string|null};
export type CalibrationTransfer={version:1;currency:"CZK";start:string;end:string;asOf:string;count:number;skippedGaps:number;sources:Source[];config:CorrelatedPortfolio;sample?:HistoricalMonthlySample[]};
function date(v:unknown):v is string{
 if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 const t=Date.parse(v+"T00:00:00Z");
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v;
}
const str=(v:unknown,max:number):v is string=>typeof v==="string"&&v.length>0&&v.length<=max;
export function validateCalibrationTransfer(raw:unknown):CalibrationTransfer{
 if(!raw||typeof raw!=="object")throw new RangeError("Chybí kalibrační balíček.");
 const r=raw as CalibrationTransfer;
 if(r.version!==1||r.currency!=="CZK"||!date(r.start)||!date(r.end)||!date(r.asOf)||r.start>=r.end||r.end>=r.asOf||
   r.end.slice(0,7)>=r.asOf.slice(0,7)||!Number.isInteger(r.count)||r.count<MIN_CALIBRATION_MONTHS||r.count>4000||
   !Number.isInteger(r.skippedGaps)||r.skippedGaps<0||r.skippedGaps>4000||
   !Array.isArray(r.sources)||r.sources.length<1||r.sources.length>4||
   !r.config||!Array.isArray(r.config.assets)||!Array.isArray(r.config.correlation)||
   r.config.assets.length!==r.sources.length)
   throw new RangeError("Neplatná metadata korunové kalibrace.");
 if(r.sources.some((s,i)=>!s||!str(s.id,100)||!str(s.name,150)||!str(s.basis,30)||!str(s.source,1000)||
    (s.lastUpdated!==null&&!str(s.lastUpdated,100))||(s.warning!==null&&!str(s.warning,2000))||
    r.config.assets[i]?.id!==s.id)||
    new Set(r.sources.map(s=>s.id)).size!==r.sources.length)
   throw new RangeError("Nesouhlasí identita nebo zdroj kalibračních řad.");
 validateCorrelatedPortfolio(r.config);
 if(r.sample!==undefined){
   validateHistoricalSample(r.sample,r.sources.length);
   if(r.sample.length!==r.count||r.sample[0].start!==r.start||r.sample.at(-1)?.end!==r.end)
     throw new RangeError("Historický vzorek neodpovídá období kalibrace.");
 }
 // Return a bounded, canonical shape; do not retain extraneous payload.
 return {version:1,currency:"CZK",start:r.start,end:r.end,asOf:r.asOf,count:r.count,skippedGaps:r.skippedGaps,
   ...(r.sample?{sample:r.sample.map(p=>({start:p.start,end:p.end,gross:[...p.gross]}))}:{}),
   sources:r.sources.map(s=>({id:s.id,name:s.name,basis:s.basis,source:s.source,lastUpdated:s.lastUpdated,warning:s.warning})),
   config:{assets:r.config.assets.map(a=>({id:a.id,weightPct:a.weightPct,expectedAnnualReturnPct:a.expectedAnnualReturnPct,annualVolatilityPct:a.annualVolatilityPct})),
     correlation:r.config.correlation.map(row=>[...row])}};
}
/** Export full precision, no historical return clipping or guessed
 * correlations. Equal weights are merely an explicitly labeled starting
 * configuration, not the user's portfolio allocation. */
export function buildCalibrationTransfer(report:Report,sources:readonly Source[]):CalibrationTransfer{
 if(report.currency!=="CZK"||report.reason||!report.start||!report.end||report.metrics.length!==sources.length)
   throw new RangeError("Přenos vyžaduje úplnou korunovou kalibraci.");
 const assets=report.metrics.map((m,i)=>{
   if(m.id!==sources[i].id||m.annualExpectedPct===null||m.annualLogVolPct===null)
     throw new RangeError("Neúplné nebo nesouhlasící parametry.");
   return {id:m.id,weightPct:100/report.metrics.length,expectedAnnualReturnPct:m.annualExpectedPct,annualVolatilityPct:m.annualLogVolPct};
 });
 const correlation=report.correlations.map(row=>row.map(v=>{
   if(v===null)throw new RangeError("Nedefinovaná korelace; nelze automaticky přenést.");
   return v;
 }));
 return validateCalibrationTransfer({version:1,currency:"CZK",start:report.start,end:report.end,asOf:report.asOf,count:report.count,skippedGaps:report.skippedGaps,sources:[...sources],config:{assets,correlation},sample:report.sample});
}
export function parseCalibrationTransfer(raw:string){
 if(raw.length>64000)throw new RangeError("Kalibrační balíček je příliš velký.");
 return validateCalibrationTransfer(JSON.parse(raw));
}
