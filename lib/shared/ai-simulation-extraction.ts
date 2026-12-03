import {AI_SIMULATION_FIELDS,emptyAiSimulationDraft,type AiSimulationDraft} from "./ai-simulation-evidence.ts";
import {validLocalQuestion} from "./local-analysis.ts";
type Key=keyof AiSimulationDraft;
type Rule={key:Key;patterns:readonly string[]};
const integer=/-?(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)/.source;
const decimal=/-?\d+(?:[,.]\d+)?/.source;
const money="("+integer+")"+/\s*kc\b/.source;
const pct="("+decimal+")"+/\s*%/.source;
const annual=/\brocn(?:i|im|iho)\s+/.source;
const rules:readonly Rule[]=[
 {key:"initialCzk",patterns:[/\b(?:pocatecn(?:i|im|iho) kapital\w*|startovn(?:i|im|iho) kapital\w*|na zacatku(?: mam)?)\s*[:=]?\s*/.source+money]},
 {key:"monthlyContributionCzk",patterns:[/\b(?:mesicn(?:i|im|iho) vklad\w*|mesicne investu\w*|mesicne vklad\w*)\s*[:=]?\s*/.source+money,/\b(?:investov\w*|investu\w*|vkladam|vkladat|posilam)\s+/.source+money+/\s+(?:mesicne|kazdy mesic)\b/.source]},
 {key:"years",patterns:[/\b(?:za|po dobu|horizont(?:u)?)\s*[:=]?\s*/.source+"("+integer+")"+/\s+(?:let|rok|roky|roku)\b/.source]},
 {key:"annualReturnPct",patterns:[annual+/(?:vynos\w*|zhodnocen\w*)\s*[:=]?\s*/.source+pct,/\b(?:vynos\w*|zhodnocen\w*)\s*[:=]?\s*/.source+pct+/\s*(?:rocne\b|p\.?\s*a\.?(?![a-z]))/.source]},
 {key:"annualInflationPct",patterns:[annual+/inflac\w*\s*[:=]?\s*/.source+pct,/\binflac\w*\s*[:=]?\s*/.source+pct+/\s*rocne\b/.source]},
 {key:"annualContributionIncreasePct",patterns:[annual+/rust\w*\s+vklad\w*\s*[:=]?\s*/.source+pct,/\b(?:rust\w*|zvysov\w*)\s+vklad\w*\s*[:=]?\s*/.source+pct+/\s*rocne\b/.source]},
 {key:"withdrawalRatePct",patterns:[annual+/mir\w*\s+vyber\w*\s*[:=]?\s*/.source+pct,/\bmir\w*\s+vyber\w*\s*[:=]?\s*/.source+pct+/\s*rocne\b/.source]},
 {key:"targetMonthlyIncomeCzk",patterns:[/\bcilov\w*\s+mesicn\w*\s+prijem\w*\s*[:=]?\s*/.source+money+/\s+v dnesnich cenach\b/.source,/\bcilov\w*\s+mesicn\w*\s+prijem\w*\s+v dnesnich cenach\s*[:=]?\s*/.source+money]},
];
export type SimulationExtraction={values:Partial<Record<Key,number>>;ambiguous:Key[]};
/** Explicit, bounded Czech patterns only. No inference, defaults, currency
 * conversion, age arithmetic or model calls. All values are editable proposals. */
export function extractSimulationParameters(question:unknown):SimulationExtraction{
 const values:SimulationExtraction["values"]={},ambiguous:Key[]=[];
 if(!validLocalQuestion(question))return {values,ambiguous};
 const text=question.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/\u2212/g,"-");
 for(const rule of rules){
   const field=AI_SIMULATION_FIELDS.find(f=>f.key===rule.key)!;
   const candidates=new Set<number>();let invalid=false;
   for(const pattern of rule.patterns){
     for(const m of text.matchAll(new RegExp(pattern,"g"))){
       const start=m.index??0,end=start+m[0].length;
       if(/\b(?:ne|nikoli|nikoliv|bez)\s*$/.test(text.slice(0,start))||
          /^\s*(?:az|nebo|[-–—])\s*-?\d/.test(text.slice(end))){invalid=true;continue;}
       const n=Number(m[1].replace(/[ \u00a0\u202f]/g,"").replace(",","."));
       if(!Number.isFinite(n)||n<field.min||n>field.max||(field.step===1&&!Number.isSafeInteger(n))){invalid=true;continue;}
       candidates.add(n===0?0:n);
     }
   }
   if(invalid||candidates.size>1)ambiguous.push(rule.key);
   else if(candidates.size===1)values[rule.key]=[...candidates][0];
 }
 return {values,ambiguous};
}
/** Explicit replacement: missing and ambiguous values are cleared, not
 * inherited from an earlier scenario. No external state is changed. */
export function simulationDraftFromExtraction(extraction:SimulationExtraction):AiSimulationDraft{
 const draft=emptyAiSimulationDraft();
 for(const field of AI_SIMULATION_FIELDS){
   const n=extraction.values[field.key];
   if(typeof n==="number"&&!extraction.ambiguous.includes(field.key))draft[field.key]=String(n);
 }
 return draft;
}
