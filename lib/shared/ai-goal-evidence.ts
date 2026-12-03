import type {LocalAnalysis,LocalFinding} from "./local-analysis.ts";
import {ageOnDate,isValidBirthDate,isCalendarDate,monthsUntilAge} from "../simulator/age.ts";
export const GOAL_ANALYSIS_SCHEMA="financeos-goal-analysis-v1" as const;
export type GoalEvidenceSettings={birthDate:string|null;targetAge:number|null;targetMonthlyIncomeCzk:number|null;withdrawalRatePct:number|null};
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:12})+" %";
const safe=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER/100;
/** A declared goal, not an actual financial position. Exact birth date stays
 * inside this projector; only integer age and rounded month horizon leave it. */
export function buildGoalAnalysis(asOf:string,settings:GoalEvidenceSettings):LocalAnalysis{
 if(!isCalendarDate(asOf))throw Error("Invalid date");
 const findings:LocalFinding[]=[];
 const add=(id:string,title:string,status:LocalFinding["status"],detail:string)=>findings.push({id,title,status,detail});
 const {age,horizon,targetAge,income,rate,target}=deriveGoalParameters(asOf,settings);
 const validTarget=safe(target);
 add("goal-horizon","Deklarovaný věk a horizont",age===null&&targetAge===null?"unavailable":horizon===null?"attention":"observed",
   "Referenční den UTC: "+asOf+". Evidovaný současný věk: "+(age===null?"nedoložen":age+" let")+". Deklarovaný cílový věk: "+(targetAge===null?"nenastaven":targetAge+" let")+". "+
   (horizon!==null?"Zbývající modelový horizont: "+horizon+" měsíců, necelý poslední měsíc zaokrouhlen nahoru.":age!==null&&targetAge!==null&&targetAge<=age?"Cílový věk již nastal nebo uplynul; budoucí horizont není stanoven.":"Budoucí horizont nelze určit v podporovaném rozsahu 0–100 let.")+
   " Věk a horizont jsou odvozené z uživatelského nastavení, nikoli ověřená totožnost. Přesné datum narození není součástí tohoto podkladu.");
 add("goal-capital","Deklarovaný příjem a cílový kapitál",validTarget?"observed":income!==null||rate!==null?"attention":"unavailable",
   "Deklarovaný měsíční cíl v dnešních Kč: "+(income===null?"nenastaven":money(income))+". Deklarovaná roční míra výběru: "+(rate===null?"nenastavena":pct(rate))+". "+
   (validTarget?"Aritmeticky potřebný kapitál v dnešních Kč: "+money(target)+".":"Potřebný kapitál nelze bezpečně určit.")+
   " Jde o výpočet měsíční cíl × 12 / roční míra výběru, nikoli doporučenou sazbu, garantovaný příjem, plán udržitelného čerpání ani skutečný stav investic. Bez údajů o majetku, budoucích vkladech, výnosu, inflaci, daních či poplatcích nelze odhadnout dosažení cíle.");
 return {schema:GOAL_ANALYSIS_SCHEMA,findings};
}

export function deriveGoalParameters(asOf:string,settings:GoalEvidenceSettings){
 if(!isCalendarDate(asOf))throw Error("Invalid date");
 let age:number|null=null,horizon:number|null=null;
 const targetAge=typeof settings.targetAge==="number"&&Number.isInteger(settings.targetAge)&&settings.targetAge>=1&&settings.targetAge<=120?settings.targetAge:null;
 if(typeof settings.birthDate==="string"&&isValidBirthDate(settings.birthDate,asOf)){
   try{
     const current=ageOnDate(settings.birthDate,asOf);
     if(current>=0&&current<=120){
       age=current;
       if(targetAge!==null&&targetAge>current){
         const months=monthsUntilAge(settings.birthDate,targetAge,asOf);
         if(months>0&&months<=1200)horizon=months;
       }
     }
   }catch{/* Invalid or out-of-range calendar metadata remains unknown. */}
 }
 const income=safe(settings.targetMonthlyIncomeCzk)&&settings.targetMonthlyIncomeCzk>0&&settings.targetMonthlyIncomeCzk<=1e9?settings.targetMonthlyIncomeCzk:null;
 const rate=safe(settings.withdrawalRatePct)&&settings.withdrawalRatePct>0&&settings.withdrawalRatePct<=100?settings.withdrawalRatePct:null;
 const target=income!==null&&rate!==null?income*12/(rate/100):null;
 const validTarget=safe(target);
 return {age,horizon,targetAge,income,rate,target,validTarget};
}
