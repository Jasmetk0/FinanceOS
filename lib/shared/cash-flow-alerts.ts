import type {parseCashFlowComparison} from "./cash-flow-comparison.ts";
type Comparison=ReturnType<typeof parseCashFlowComparison>;
export type CashFlowAlert={id:string;status:"attention"|"unavailable"|"observed";title:string;detail:string};
const pct=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2});
/** Fixed descriptive rules, evaluated only on demand. No investment
 * recommendations, persistence, scheduled monitoring or model transmission. */
export function evaluateCashFlowAlerts(report:Comparison):CashFlowAlert[]{
 const {previous,recent,delta}=report;
 const alerts:CashFlowAlert[]=[];
 if(previous.missingMonths.length||recent.missingMonths.length){
   alerts.push({id:"coverage",status:"unavailable",title:"Chybějící měsíční evidence",detail:"Předchozí období: "+previous.observedMonths+"/"+previous.expectedMonths+"; poslední období: "+recent.observedMonths+"/"+recent.expectedMonths+". Změny nelze spolehlivě vyčíslit."});
 }else{
   alerts.push({id:"coverage",status:"observed",title:"Měsíční evidence",detail:"V obou obdobích je evidován každý měsíc. To neprokazuje úplnost jednotlivých transakcí."});
 }
 if(recent.netCzk===null)alerts.push({id:"negative-net",status:"unavailable",title:"Záporný čistý tok",detail:"Poslední období nemá všechny měsíční souhrny."});
 else alerts.push({id:"negative-net",status:recent.netCzk<0?"attention":"observed",title:"Záporný čistý tok",detail:recent.netCzk<0?"Evidovaný čistý tok za poslední období je záporný.":"Evidovaný čistý tok za poslední období není záporný."});
 if(delta.savingsRatePp===null)alerts.push({id:"savings-drop",status:"unavailable",title:"Pokles míry úspor",detail:"Srovnatelná míra úspor chybí alespoň v jednom období."});
 else alerts.push({id:"savings-drop",status:delta.savingsRatePp<=-5?"attention":"observed",title:"Pokles míry úspor",detail:"Změna: "+pct(delta.savingsRatePp)+" p. b. Orientační hranice upozornění: pokles o 5 p. b. nebo více."});
 const incomeChange=previous.grossCzk!==null&&previous.grossCzk>0&&recent.grossCzk!==null?(recent.grossCzk-previous.grossCzk)/previous.grossCzk*100:null;
 if(incomeChange===null||!Number.isFinite(incomeChange))alerts.push({id:"income-drop",status:"unavailable",title:"Pokles příjmů",detail:"Chybí srovnatelné příjmy nebo kladný výchozí základ."});
 else alerts.push({id:"income-drop",status:incomeChange<=-10?"attention":"observed",title:"Pokles příjmů",detail:"Změna: "+pct(incomeChange)+" %. Orientační hranice upozornění: pokles o 10 % nebo více."});
 return alerts;
}
