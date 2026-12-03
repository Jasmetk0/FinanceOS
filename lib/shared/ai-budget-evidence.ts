import type {FinancialValues} from "./ai-financial-view.ts";
import {BUDGET_ANALYSIS_SCHEMA,type LocalAnalysis,type LocalFinding} from "./local-analysis.ts";
type BudgetMonth={month:string;incomeCzk:number;giftsCzk:number;interestCzk:number;cashbackCzk:number;expensesCzk:number;netCzk:number};
const fields=["incomeCzk","giftsCzk","interestCzk","cashbackCzk","expensesCzk","netCzk"] as const;
const monthPattern=/^\d{4}-(0[1-9]|1[0-2])$/;
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
/** Same existing personal cash-flow scope as FinanceOS, not the investment
 * ledger or complete bank statement. No names, categories or source labels. */
export function buildBudgetAnalysis(months:readonly BudgetMonth[],throughMonth:string,collect?:(values:FinancialValues)=>void):LocalAnalysis{
 const report=(status:LocalFinding["status"],detail:string):LocalAnalysis=>({schema:BUDGET_ANALYSIS_SCHEMA,findings:[{id:"budget-totals",title:"Evidované příjmy, výdaje a úspory",status,detail}]});
 if(!monthPattern.test(throughMonth)||months.length>3)return report("unavailable","Neplatný rozsah měsíčních souhrnů.");
 if(!months.length)return report("unavailable","Nejsou dostupné evidované měsíční souhrny. Nelze potvrdit nulové příjmy ani výdaje.");
 const totals={incomeCzk:0,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:0,netCzk:0};
 for(let i=0;i<months.length;i++){
   const m=months[i];
   if(!monthPattern.test(m.month)||m.month>throughMonth||(i>0&&m.month<=months[i-1].month)||!fields.every(k=>Number.isFinite(m[k])))return report("unavailable","Měsíční souhrny obsahují neplatné údaje; částky nejsou doloženy.");
   for(const k of fields)totals[k]+=m[k];
 }
 const gross=totals.incomeCzk+totals.giftsCzk+totals.interestCzk+totals.cashbackCzk;
 const rate=gross>0?totals.netCzk/gross*100:null;
 if(!fields.every(k=>Number.isFinite(totals[k])&&Math.abs(totals[k])<=Number.MAX_SAFE_INTEGER/100)||!Number.isFinite(gross)||Math.abs(gross)>Number.MAX_SAFE_INTEGER/100||(rate!==null&&!Number.isFinite(rate)))
   return report("unavailable","Souhrn částek je mimo bezpečný číselný rozsah.");
 const detail="Poslední "+months.length+" dostupné měsíční souhrny (maximálně 3): "+months.map(m=>m.month).join(", ")+". "+
   "Příjmy celkem včetně darů, úroků a cashbacku: "+money(gross)+". "+
   "Příjmy: "+money(totals.incomeCzk)+", dary: "+money(totals.giftsCzk)+", úroky: "+money(totals.interestCzk)+", cashback: "+money(totals.cashbackCzk)+". "+
   "Evidované čisté výdaje po refundacích: "+money(totals.expensesCzk)+". Čisté cash flow: "+money(totals.netCzk)+". "+
   (rate===null?"Míra úspor není doložena (bez kladného souhrnu příjmů). ":"Míra úspor: "+rate.toLocaleString("cs-CZ",{maximumFractionDigits:1})+" %. ")+
   "Pouze známé CZK toky ze stejné evidence osobního cash flow v aplikaci (ruční záznamy a evidované kartové toky Trading 212). Nejde o úplný rozpočet, všechny investiční příjmy ani potvrzený stav hotovosti. Chybějící měsíce nejsou nuly; poslední měsíc může být neúplný.";
 collect?.({income:gross,expenses:totals.expensesCzk,net:totals.netCzk,rate});
 return report("observed",detail);
}
