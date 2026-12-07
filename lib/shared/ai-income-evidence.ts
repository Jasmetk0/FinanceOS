import type {FinancialValues} from "./ai-financial-view.ts";
import {INCOME_ANALYSIS_SCHEMA,type LocalAnalysis,type LocalFinding} from "./local-analysis.ts";
import {parseIncomeYtdResponse} from "./income-response.ts";
import {compareIncomeYtd} from "./income-ytd.ts";
const titles=[["income-dividends","Evidované dividendy"],["income-interest","Evidované úroky"],["income-withholding","Evidovaná srážková daň"]] as const;
const safeAmount=(n:number)=>Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER/100;
const safeCount=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
const percentage=(n:number)=>n.toLocaleString("cs-CZ",{maximumFractionDigits:2})+" %";
type Amount={knownCzk:number;knownCount:number;missingCount:number};
const valid=(a:Amount)=>safeAmount(a.knownCzk)&&safeCount(a.knownCount)&&safeCount(a.missingCount)&&safeCount(a.knownCount+a.missingCount);
function describe(a:Amount){
 return a.knownCount>0?money(a.knownCzk)+" (záznamy se známou částkou: "+a.knownCount+", bez částky v Kč: "+a.missingCount+")":
   "částka nedoložena (záznamy se známou částkou: 0, bez částky v Kč: "+a.missingCount+")";
}
/** Only aggregated, recorded investment income in aligned year-to-date windows.
 * No names, provider identities, future yield or assumptions of tax completeness. */
export function buildIncomeAnalysis(asOf:string,raw:unknown,collect?:(values:FinancialValues)=>void):LocalAnalysis{
 const findings:LocalFinding[]=[];
 const report={schema:INCOME_ANALYSIS_SCHEMA,findings};
 const unavailable=(i:number,detail:string)=>findings.push({id:titles[i][0],title:titles[i][1],status:"unavailable",detail});
 const parsed=parseIncomeYtdResponse(raw,asOf);
 if(!parsed){for(let i=0;i<titles.length;i++)unavailable(i,"Neplatné podklady příjmů; částku nelze doložit.");return report;}
 const values:FinancialValues={};
 const [previous,current]=parsed.windows;
 const ranges="Období: "+current.from+" až "+current.through+"; srovnávací období: "+previous.from+" až "+previous.through+". ";
 const caveat="Jde o evidované toky na investičních účtech, nikoli garantovaný úplný příjem, čistý příjem po dani nebo budoucí výplatu.";
 for(const [i,c] of compareIncomeYtd(parsed.rows,null,parsed.unassignedDates).entries()){
   if(!valid(c.current)||!valid(c.previous)||!safeCount(c.unassignedDateCount)){
     unavailable(i,"Souhrn částek nebo počtů je mimo bezpečný rozsah.");continue;
   }
   const prefix=i===0?"div":"interest";
   values[prefix+"-current"]=c.current.knownCount>0?c.current.knownCzk:null;
   values[prefix+"-previous"]=c.previous.knownCount>0?c.previous.knownCzk:null;
   const partial=c.current.missingCount>0||c.previous.missingCount>0||c.unassignedDateCount>0||!c.sameProviders||c.previous.knownCount===0;
   const comparison=c.deltaCzk!==null&&safeAmount(c.deltaCzk)
     ?"Změna evidované částky: "+money(c.deltaCzk)+". "+(c.growthPct!==null&&safeAmount(c.growthPct)?"Relativní změna: "+percentage(c.growthPct)+". ":"Relativní změna není doložena. ")
     :"Srovnání změny není doloženo (chybějící nebo nesrovnatelné podklady). ";
   findings.push({id:titles[i][0],title:titles[i][1],status:c.current.knownCount===0?"unavailable":partial?"attention":"observed",
     detail:ranges+"Letos: "+describe(c.current)+". Loni: "+describe(c.previous)+". Záznamy bez platného data napříč historií: "+c.unassignedDateCount+". "+comparison+caveat});
 }
 const withholding=(period:"current"|"previous")=>parsed.rows.filter(r=>r.period===period&&r.bucket==="withholding").reduce((a,r)=>({knownCzk:a.knownCzk+r.knownCzk,knownCount:a.knownCount+r.knownCount,missingCount:a.missingCount+r.missingCount}),{knownCzk:0,knownCount:0,missingCount:0});
 const a=withholding("current"),b=withholding("previous");
 const undated=parsed.unassignedDates.filter(r=>r.bucket==="withholding").reduce((n,r)=>n+r.count,0);
 if(!valid(a)||!valid(b)||!safeCount(undated))unavailable(2,"Souhrn srážkové daně je mimo bezpečný rozsah.");
 else findings.push({id:titles[2][0],title:titles[2][1],status:a.knownCount===0?"unavailable":a.missingCount||b.missingCount||undated?"attention":"observed",
   detail:ranges+"Letos: "+describe(a)+". Loni: "+describe(b)+". Záznamy bez platného data napříč historií: "+undated+". Samostatný podepsaný součet evidovaných daňových záznamů, včetně případných oprav. Neodečítá se automaticky od dividend ani úroků: souvislost a úplnost daně nejsou doloženy."});
 if(valid(a)&&valid(b)&&safeCount(undated)){
   values["tax-current"]=a.knownCount>0?a.knownCzk:null;
   values["tax-previous"]=b.knownCount>0?b.knownCzk:null;
 }
 collect?.(values);
 return report;
}
