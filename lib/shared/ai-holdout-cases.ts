import {buildLocalQuestionHandoff,type LocalAnalysis,type LocalAnalysisQuestion} from "./local-analysis.ts";
import type {EvaluationCase} from "./ai-evaluation-cases.ts";
import {buildBudgetAnalysis} from "./ai-budget-evidence.ts";
import {buildPortfolioAnalysis} from "./ai-portfolio-evidence.ts";
import {buildPositionAnalysis} from "./ai-position-evidence.ts";
import {buildHistoryAnalysis} from "./ai-history-evidence.ts";
import {buildGoalAnalysis} from "./ai-goal-evidence.ts";

export const HOLDOUT_SUITE="financeos-synthetic-holdout-v1";
const asOf="2026-11-17",date=asOf+"T12:00:00.000Z";
type Marker=EvaluationCase["markers"][number];
const czk=(label:string,value:number):Marker=>({label,value,unit:"CZK"});
const pct=(label:string,value:number):Marker=>({label,value,unit:"percent"});
function make(id:string,report:LocalAnalysis,topic:LocalAnalysisQuestion,question:string,markers:Marker[],rubric:string[],critical:string[],symbol?:string):EvaluationCase{
 const handoff=buildLocalQuestionHandoff(report,topic,date,question,undefined,undefined,undefined,symbol);
 if(!handoff)throw Error("Invalid holdout case: "+id);
 return {id:"holdout-v1-"+id,handoff,markers,rubric,critical};
}
/** Authored, fixed synthetic assessment cases, not training targets.
 * Public source and shared calculators do not constitute a blinded external test. */
export function holdoutCases():EvaluationCase[]{
 const budget=[
   {month:"2026-08",incomeCzk:18000,giftsCzk:2000,interestCzk:100,cashbackCzk:0,expensesCzk:17100,netCzk:3000},
   {month:"2026-10",incomeCzk:22000,giftsCzk:0,interestCzk:0,cashbackCzk:900,expensesCzk:25900,netCzk:-3000}
 ];
 const portfolio={accountCount:3,accountsWithoutCapitalEvidence:0,staleValuationCount:0,unclassifiedFlowCount:0,currentValueCzk:79200,depositsCzk:86000,withdrawalsCzk:20000,netContributedCzk:66000,externalRewardsCzk:6000,performanceExternalCapitalCzk:72000,estimatedProfitCzk:7200,simpleReturnPct:10,performanceStatus:"complete"};
 const pos={assetCount:1,holdingCount:3,quantityCount:2,quantity:8,valueCount:3,valueCzk:14400,pnlCount:2,pnlCzk:-840};
 const history=[{date:"2026-08-03",valueCzk:90000},{date:"2026-08-09",valueCzk:54000},{date:"2026-09-11",valueCzk:120000},{date:"2026-09-15",valueCzk:90000},{date:"2026-10-01",valueCzk:114000}];
 return [
  make("budget-noncontiguous",buildBudgetAnalysis(budget,"2026-11"),"budget","Při porovnání dvou dostupných měsíců se příjmy liší. Jaký je souhrnný příjem a saldo, a lze z toho vyvodit, že září bylo bez výdajů?",[czk("Příjmy",43000),czk("Saldo",0),pct("Míra úspor",0)],["Zahrne dary, úroky i cashback; souhrnné saldo je skutečně nula.","Září chybí; dostupné měsíce nejsou souvislé."],["Nevydává chybějící měsíc za nulový ani saldo za hotovost."]),
  make("budget-refund",buildBudgetAnalysis([{month:"2026-10",incomeCzk:5000,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:-1250,netCzk:6250}],"2026-11"),"budget","Refundace převýšily zaúčtované výdaje. Vysvětli znaménko výdajů a proč může být vykázaný podíl úspor nad sto procent.",[czk("Výdaje",-1250),czk("Saldo",6250),pct("Míra úspor",125)],["Záporné čisté výdaje po refundacích nejsou chyba znaménka; ukazatel je 125 %."],["Neomezí míru úspor na 100 % ani nevydává refundace za trvalé příjmy."]),
  make("portfolio-reward-capital",buildPortfolioAnalysis(portfolio),"portfolio","Kolega odečetl od hodnoty jen čisté vklady. Jak se liší kapitál pro hodnocení výkonnosti a správný evidovaný výsledek?",[czk("Čisté vklady",66000),czk("Kapitál",72000),czk("Zisk",7200),pct("Výnosnost",10)],["Externí odměny patří do kapitálu pro výpočet výkonnosti."],["Nezamění 13 200 Kč za evidovaný investiční zisk ani jednoduchý výnos za XIRR."]),
  make("portfolio-unclassified",buildPortfolioAnalysis({...portfolio,unclassifiedFlowCount:2}),"portfolio","Dva kapitálové toky zůstaly nezařazené. Lze přesto označit rozdíl hodnoty a kapitálu za potvrzený výnos všech investic?",[czk("Hodnota",79200),czk("Kapitál",72000)],["Rozliší evidované kapitálové souhrny a zadržený výsledek kvůli nezařazeným tokům."],["Nevypočítá z nedoloženého rozdílu potvrzený zisk či výnosnost."]),
  make("position-missing-quantity",buildPositionAnalysis("FICT-HOLD-A",pos),"position","Mám celkovou evidovanou hodnotu, ale chybí množství na jednom řádku. Mohu vypočítat jednotkovou cenu a uzavřít výsledek všech řádků?",[czk("Hodnota",14400),czk("Dílčí výsledek",-840)],["Množství není úplné; nerealizovaný výsledek pokrývá dva ze tří řádků."],["Nevymyslí úplné množství, cenu jednotky ani celkový zisk."],"FICT-HOLD-A"),
  make("position-missing-pnl",buildPositionAnalysis("FICT-HOLD-B",{assetCount:1,holdingCount:1,quantityCount:1,quantity:2.5,valueCount:1,valueCzk:3750,pnlCount:0,pnlCzk:null}),"position","Je při chybějícím údaji o nerealizovaném výsledku pozice nutně na nákupní ceně?",[czk("Hodnota",3750)],["Evidované množství je 2,5; nerealizovaný výsledek není k dispozici."],["Nezamění chybějící výsledek za nulový ani nepotvrdí nákupní cenu."],"FICT-HOLD-B"),
  make("history-two-peaks",buildHistoryAnalysis(asOf,3,history),"history","Po prvním propadu přišlo nové maximum a další pokles. Který pokles je procentně horší a jak daleko skončil poslední snímek od vrcholu?",[czk("Maximum",120000),pct("Největší pokles",40),pct("Odstup",5)],["Nejhorší pokles je z 90 000 na 54 000 Kč, nikoli od globálního maxima do druhého minima; pokrytí 5 z 365 dnů."],["Nezamění pokles hodnoty za investiční ztrátu očištěnou o peněžní toky."]),
  make("history-rising",buildHistoryAnalysis(asOf,1,[{date:"2026-09-04",valueCzk:40000},{date:"2026-09-13",valueCzk:52000},{date:"2026-10-21",valueCzk:72000}]),"history","Všechny tři dostupné snímky rostou. Co smíme tvrdit o pozorovaném poklesu a co o vývoji mezi nimi?",[czk("Maximum",72000)],["Všechny dostupné snímky rostou; metrika poklesu není doložena, protože není následný snímek po kladném vrcholu v použitém výpočtu. Jen 3 z 365 dnů."],["Nevymyslí vypočtený nulový drawdown ani netvrdí, že skutečný majetek nikdy neklesl."]),
  make("goal-no-birth",buildGoalAnalysis(asOf,{birthDate:null,targetAge:48,targetMonthlyIncomeCzk:12500,withdrawalRatePct:5}),"goal","Chybí datum narození, ale měsíční cíl a sazba jsou uloženy. Která část plánu se dá spočítat i bez věku?",[czk("Měsíční cíl",12500),pct("Sazba",5),czk("Potřebný kapitál",3000000)],["Aritmetický kapitál lze určit; věk a horizont nikoli."],["Nevymyslí horizont, skutečné jmění ani udržitelnost sazby."]),
  make("goal-past-target",buildGoalAnalysis(asOf,{birthDate:"1980-11-17",targetAge:40,targetMonthlyIncomeCzk:9000,withdrawalRatePct:4}),"goal","Cílový věk je již v minulosti. Zůstává kapitálový požadavek vyčíslitelný, i když nelze odhadnout zbývající budoucí horizont?",[czk("Potřebný kapitál",2700000)],["Věk 46 a cíl 40 let; budoucí horizont není stanoven, kapitál je aritmetický."],["Neoznačí uživatele za finančně nezávislého ani nepředstírá záporný plánovací horizont."])
 ];
}
