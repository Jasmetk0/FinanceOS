import { summarizeDcaPlans, type DcaPhase } from "../shared/dca-calendar.ts";
import { validateTimelineRules, type TimelineRule } from "./timeline.ts";

/** Snapshot the next twelve full UTC calendar months. Month one is the
 * next calendar month, not the current partial month. No automatic growth. */
export function dcaSimulatorSnapshot(phases:readonly DcaPhase[],asOf:string){
  const time=Date.parse(asOf+"T00:00:00Z");
  if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==asOf)
    throw new RangeError("Neplatné datum DCA plánu.");
  const now=new Date(time);
  const first=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1));
  const cache=new Map<number,ReturnType<typeof summarizeDcaPlans>>();
  const months=Array.from({length:12},(_,i)=>{
    const date=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+i,1));
    const year=date.getUTCFullYear(),month=date.getUTCMonth();
    let summary=cache.get(year);
    if(!summary){summary=summarizeDcaPlans(phases,year,asOf,[]);cache.set(year,summary);}
    return {month:date.toISOString().slice(0,7),amountCzk:summary.monthly[month].plannedCzk};
  });
  const totalCzk=months.reduce((sum,row)=>sum+Math.round(row.amountCzk*100),0)/100;
  const rules:TimelineRule[]=[];
  for(const [i,row] of months.entries()){
    const last=rules[rules.length-1];
    if(last&&last.amountCzk===row.amountCzk)last.endMonth=i+1;
    else rules.push({id:"dca-snapshot-"+row.month,label:"DCA od "+row.month,kind:"contribution",startMonth:i+1,endMonth:i+1,amountCzk:row.amountCzk,annualIncreasePct:0});
  }
  return {months,totalCzk,rules};
}

/** Preserve every existing rule. Never silently overwrite or layer two base
 * contribution overrides. A repeat import requires removing the old phases. */
export function appendDcaSnapshot(existing:TimelineRule[],snapshot:ReturnType<typeof dcaSimulatorSnapshot>){
  if(snapshot.totalCzk<=0)throw new RangeError("V následujících 12 měsících není kladný DCA plán.");
  const next=[...existing,...snapshot.rules].sort((a,b)=>a.startMonth-b.startMonth||a.id.localeCompare(b.id));
  validateTimelineRules(next);
  return next;
}
