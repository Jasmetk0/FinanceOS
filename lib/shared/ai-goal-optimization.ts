import type {LocalAnalysis,LocalFinding} from "./local-analysis.ts";
import {deriveGoalParameters,type GoalEvidenceSettings} from "./ai-goal-evidence.ts";
import {simulate,type SimulatorInputs} from "../simulator/engine.ts";
export const GOAL_OPTIMIZATION_SCHEMA="financeos-goal-optimization-v1" as const;
export const GOAL_SCENARIO_FIELDS=[
 {key:"initialCzk",label:"Cíl: počáteční kapitál (Kč)",min:0,max:1e12,step:1},
 {key:"monthlyContributionCzk",label:"Cíl: měsíční vklad (Kč)",min:0,max:1e9,step:1},
 {key:"annualReturnPct",label:"Cíl: předpokládaný roční výnos (%)",min:-50,max:50,step:0.1},
 {key:"annualInflationPct",label:"Cíl: předpokládaná roční inflace (%)",min:-5,max:20,step:0.1},
 {key:"annualContributionIncreasePct",label:"Cíl: roční růst vkladů (%)",min:-20,max:20,step:0.1}
] as const;
export type GoalScenario=Pick<SimulatorInputs,typeof GOAL_SCENARIO_FIELDS[number]["key"]>;
export type GoalScenarioDraft=Record<keyof GoalScenario,string>;
export function emptyGoalScenarioDraft():GoalScenarioDraft{return {initialCzk:"",monthlyContributionCzk:"",annualReturnPct:"",annualInflationPct:"",annualContributionIncreasePct:""};}
export function parseGoalScenario(raw:unknown):GoalScenario|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==GOAL_SCENARIO_FIELDS.length)return null;
 for(const f of GOAL_SCENARIO_FIELDS){
   const n=r[f.key];
   if(!Object.hasOwn(r,f.key)||typeof n!=="number"||!Number.isFinite(n)||n<f.min||n>f.max||(f.step===1&&!Number.isSafeInteger(n)))return null;
 }
 return Object.fromEntries(GOAL_SCENARIO_FIELDS.map(f=>[f.key,r[f.key]])) as GoalScenario;
}
export function parseGoalScenarioDraft(draft:GoalScenarioDraft){
 return parseGoalScenario(Object.fromEntries(GOAL_SCENARIO_FIELDS.map(f=>[f.key,/^-?\d+(?:\.\d+)?$/.test(draft[f.key])?Number(draft[f.key]):NaN])));
}
const safe=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER/100;
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:12})+" %";
export function buildGoalOptimization(asOf:string,settings:GoalEvidenceSettings,raw:unknown):LocalAnalysis|null{
 const scenario=parseGoalScenario(raw);if(!scenario)return null;
 const goal=deriveGoalParameters(asOf,settings),findings:LocalFinding[]=[];
 const add=(id:string,title:string,status:LocalFinding["status"],detail:string)=>findings.push({id,title,status,detail});
 const unavailable=(detail:string)=>{
   findings.length=0;
   add("goal-projection","Modelové dosažení uloženého cíle","unavailable",detail);
   add("goal-contribution","Modelový potřebný měsíční vklad","unavailable","Potřebný vklad nelze bezpečně určit.");
   return {schema:GOAL_OPTIMIZATION_SCHEMA,findings};
 };
 const {horizon,targetAge,income,rate,target}=goal;
 if(horizon===null||income===null||rate===null||target===null||!safe(target)||target<=0)return unavailable("Chybí použitelný budoucí horizont, kladný deklarovaný příjem nebo míra výběru v uloženém cíli. Žádné automatické náhradní hodnoty.");
 const inputs:SimulatorInputs={...scenario,years:horizon/12,targetMonthlyIncomeCzk:income,withdrawalRatePct:rate};
 try{
   const forecast=simulate(inputs,horizon);
   const zero=simulate({...inputs,monthlyContributionCzk:0},horizon);
   // Independent unit-contribution accumulation avoids subtracting two large
   // nearly equal projections to obtain the linear contribution coefficient.
   const unit=simulate({...inputs,initialCzk:0,monthlyContributionCzk:1},horizon);
   const valid=(f:ReturnType<typeof simulate>)=>f.points.every(p=>[p.nominalCzk,p.realCzk,p.paidInCzk,p.targetNominalCzk].every(safe));
   if(!valid(forecast)||!valid(zero)||!valid(unit)||unit.last.realCzk<=0)return unavailable("Modelový výpočet překročil bezpečný číselný rozsah.");
   const real=forecast.last.realCzk,monthly=real*rate/100/12,gap=real-target;
   if(![monthly,gap].every(safe))return unavailable("Modelový výpočet překročil bezpečný číselný rozsah.");
   add("goal-projection","Modelové dosažení uloženého cíle",gap>=0?"observed":"attention",
     "Referenční den UTC "+asOf+"; deklarovaný cílový věk "+targetAge+" let, horizont "+horizon+" měsíců (necelý poslední měsíc zaokrouhlen nahoru). Cílový měsíční příjem "+money(income)+", roční míra výběru "+pct(rate)+". Potřebný kapitál v dnešních Kč "+money(target)+". Modelový konečný kapitál nominálně "+money(forecast.last.nominalCzk)+", reálně "+money(real)+". Rozdíl reálný kapitál minus cíl "+money(gap)+". Modelový měsíční výběr v dnešních cenách "+money(monthly)+". Předpoklady jsou výslovně zadané, ne stav účtu. Konstantní efektivní roční sazby, vklady na konci měsíce, růst vkladů po 12 měsících. Bez volatility, daní, poplatků a zkoušky udržitelnosti.");
   // For fixed rates and schedules with no withdrawals, terminal value is
   // affine in initial monthly contribution. Verify the rounded solution
   // using the same engine, not a second approximate formula.
   const exact=Math.max(0,(target-zero.last.realCzk)/unit.last.realCzk);
   let required=Math.ceil(exact);
   let check:ReturnType<typeof simulate>|null=null;
   if(safe(required)&&required<=1e9){
     check=simulate({...inputs,monthlyContributionCzk:required},horizon);
     if(check.last.realCzk+1e-6<target&&required<1e9){
       required++;check=simulate({...inputs,monthlyContributionCzk:required},horizon);
     }
     if(required>0){
       const lower=simulate({...inputs,monthlyContributionCzk:required-1},horizon);
       if(valid(lower)&&lower.last.realCzk+1e-6>=target){required--;check=lower;}
     }
   }
   if(!check||!valid(check)||check.last.realCzk+1e-6<target){
     add("goal-contribution","Modelový potřebný měsíční vklad","unavailable","Potřebný počáteční měsíční vklad není doložen v podporovaném rozsahu do 1 miliardy Kč a bezpečném číselném rozsahu. Neměň automaticky předpoklady.");
   }else{
     add("goal-contribution","Modelový potřebný měsíční vklad","observed",
       "Zadaný počáteční měsíční vklad "+money(scenario.monthlyContributionCzk)+". Modelový potřebný počáteční měsíční vklad "+money(required)+" (zaokrouhlení na celé Kč nahoru s numerickou tolerancí). Rozdíl potřebný minus zadaný vklad "+money(required-scenario.monthlyContributionCzk)+". Ověřený modelový reálný kapitál při tomto vkladu "+money(check.last.realCzk)+". Platí pouze při stejném horizontu, počátečním kapitálu, výnosu, inflaci a růstu vkladů. Nejde o doporučení, garanci dosažení cíle ani udržitelný plán výběrů.");
   }
   return {schema:GOAL_OPTIMIZATION_SCHEMA,findings};
 }catch{return unavailable("Modelový výpočet nelze bezpečně dokončit.");}
}
