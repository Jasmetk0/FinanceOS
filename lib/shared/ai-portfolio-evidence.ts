import type {FinancialValues} from "./ai-financial-view.ts";
import {PORTFOLIO_ANALYSIS_SCHEMA,type LocalAnalysis,type LocalFinding} from "./local-analysis.ts";
type PortfolioEvidenceInput={
 accountCount:number;accountsWithoutCapitalEvidence:number;staleValuationCount:number;unclassifiedFlowCount:number;
 currentValueCzk:number;depositsCzk:number;withdrawalsCzk:number;netContributedCzk:number;externalRewardsCzk:number;performanceExternalCapitalCzk:number;
 estimatedProfitCzk:number|null;simpleReturnPct:number|null;performanceStatus:string;
};
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
const amount=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER/100;
const count=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;
const close=(a:number,b:number)=>Math.abs(a-b)<=Math.max(0.01,Math.abs(a)*Number.EPSILON*8,Math.abs(b)*Number.EPSILON*8);
export function buildPortfolioAnalysis(p:PortfolioEvidenceInput,collect?:(values:FinancialValues)=>void):LocalAnalysis{
 const findings:LocalFinding[]=[];
 const capital=(status:LocalFinding["status"],detail:string)=>findings.push({id:"portfolio-capital",title:"Evidovaná hodnota a kapitál",status,detail});
 const result=(status:LocalFinding["status"],detail:string)=>findings.push({id:"portfolio-return",title:"Evidovaný investiční výsledek",status,detail});
 const report={schema:PORTFOLIO_ANALYSIS_SCHEMA,findings};
 if(![p.accountCount,p.accountsWithoutCapitalEvidence,p.staleValuationCount,p.unclassifiedFlowCount].every(count)||p.staleValuationCount>p.accountCount||p.accountsWithoutCapitalEvidence>p.accountCount||
    ![p.currentValueCzk,p.depositsCzk,p.withdrawalsCzk,p.netContributedCzk,p.externalRewardsCzk,p.performanceExternalCapitalCzk].every(amount)||
    !close(p.depositsCzk-p.withdrawalsCzk,p.netContributedCzk)||!close(p.netContributedCzk+p.externalRewardsCzk,p.performanceExternalCapitalCzk)||
    !["complete","partial"].includes(p.performanceStatus)){
   capital("unavailable","Neplatné nebo rozporné souhrny kapitálu.");result("unavailable","Investiční výsledek nelze doložit.");return report;
 }
 if(p.accountCount===0){capital("unavailable","Nejsou evidované investiční účty; nelze potvrdit nulovou hodnotu ani vklady.");result("unavailable","Chybí investiční účty.");return report;}
 const values:FinancialValues={value:p.currentValueCzk,deposits:p.depositsCzk,withdrawals:p.withdrawalsCzk,net:p.netContributedCzk,rewards:p.externalRewardsCzk,capital:p.performanceExternalCapitalCzk,profit:null,rate:null};
 collect?.(values);
 const partial=p.performanceStatus!=="complete"||p.staleValuationCount>0||p.unclassifiedFlowCount>0||p.accountsWithoutCapitalEvidence>0;
 capital(partial?"attention":"observed","Evidovaná hodnota "+p.accountCount+" investičních účtů (brokerage, crypto, P2P): "+money(p.currentValueCzk)+". Vklady: "+money(p.depositsCzk)+". Výběry: "+money(p.withdrawalsCzk)+". Čisté vklady: "+money(p.netContributedCzk)+". Externí odměny: "+money(p.externalRewardsCzk)+". Kapitál pro výpočet výkonnosti: "+money(p.performanceExternalCapitalCzk)+". Účty bez aktuálního ocenění: "+p.staleValuationCount+". Nedoložené toky: "+p.unclassifiedFlowCount+". Kladně oceněné účty bez evidovaných externích toků: "+p.accountsWithoutCapitalEvidence+". Nejde o celé čisté jmění, měsíční změnu ani nezávisle ověřenou historii.");
 if(partial){result("unavailable","Odhad zisku a jednoduchá výnosnost jsou pro AI zadrženy kvůli neúplné evidenci kapitálu nebo ocenění. Neznamená to nulový výnos.");return report;}
 if(!amount(p.estimatedProfitCzk)||!close(p.currentValueCzk-p.performanceExternalCapitalCzk,p.estimatedProfitCzk)){
   result("unavailable","Odhad zisku není doložen konzistentním souhrnem.");return report;
 }
 const expectedReturn=p.performanceExternalCapitalCzk>0?p.estimatedProfitCzk/p.performanceExternalCapitalCzk*100:null;
 const rateValid=expectedReturn!==null&&Number.isFinite(expectedReturn)&&typeof p.simpleReturnPct==="number"&&Number.isFinite(p.simpleReturnPct)&&close(expectedReturn,p.simpleReturnPct);
 collect?.({...values,profit:p.estimatedProfitCzk,rate:rateValid?p.simpleReturnPct:null});
 result("observed","Odhad investičního zisku/ztráty: "+money(p.estimatedProfitCzk)+". "+
   (rateValid?"Jednoduchá výnosnost: "+p.simpleReturnPct!.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %. ":"Jednoduchá výnosnost není doložena. ")+
   "Výsledek = evidovaná hodnota minus čisté vklady a externí odměny. Nejde o anualizovanou výnosnost, XIRR, realizovaný zisk, daňový základ ani ověřenou úplnou historii.");
 return report;
}
