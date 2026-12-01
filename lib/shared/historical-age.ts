import {ageOnDate,birthdayAtAge,isCalendarDate,isValidBirthDate} from "../simulator/age.ts";
import type {TimeMachinePoint} from "./time-machine.ts";
export type HistoricalAgePoint={age:number;date:string;valueCzk:number;knownProviderCount:number};
export function historicalAge(birthDate:string|null,date:string,asOf:string):number|null{
 if(!birthDate||!isValidBirthDate(birthDate,asOf)||!isCalendarDate(date)||date<birthDate||date>asOf)return null;
 try{return ageOnDate(birthDate,date);}catch{return null;}
}
/** Last covered chart point within each attained age, never an interpolation or
 * an invented birthday value. Existing chart may carry earlier valuations. */
export function buildHistoricalAgePoints(birthDate:string|null,asOf:string,points:readonly TimeMachinePoint[]){
 const byAge=new Map<number,HistoricalAgePoint>();
 for(const point of points){
   if(!point.coverage.complete||!point.coverage.knownProviders.length||point.total.valueCzk===null||!Number.isFinite(point.total.valueCzk))continue;
   const age=historicalAge(birthDate,point.date,asOf);
   if(age===null)continue;
   const previous=byAge.get(age);
   if(!previous||point.date>previous.date)byAge.set(age,{age,date:point.date,valueCzk:point.total.valueCzk,knownProviderCount:new Set(point.coverage.knownProviders).size});
 }
 return [...byAge.values()].sort((a,b)=>a.age-b.age);
}
export type HistoricalGoal={targetAge:number|null;targetMonthlyIncomeCzk:number|null;withdrawalRatePct:number|null};
export function historicalGoalContext(birthDate:string|null,goal:HistoricalGoal,asOf:string){
 const {targetAge,targetMonthlyIncomeCzk:monthly,withdrawalRatePct:rate}=goal;
 if(!birthDate||historicalAge(birthDate,asOf,asOf)===null||targetAge===null||!Number.isInteger(targetAge)||targetAge<1||targetAge>120)return null;
 const targetDate=birthdayAtAge(birthDate,targetAge);
 const capital=monthly!==null&&Number.isFinite(monthly)&&monthly>=0&&rate!==null&&Number.isFinite(rate)&&rate>0&&rate<=100?monthly*12/(rate/100):null;
 return {targetAge,targetDate,targetCapitalTodayCzk:capital!==null&&Number.isFinite(capital)?capital:null,targetReachedByCalendar:targetDate<=asOf};
}
