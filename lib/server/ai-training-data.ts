import {createHash} from "node:crypto";
import {analyzeLocalEvidence,buildLocalQuestionHandoff,parseApprovedModelResponse,type LocalAnalysis,type LocalAnalysisQuestion} from "../shared/local-analysis.ts";
import {buildBudgetAnalysis} from "../shared/ai-budget-evidence.ts";
import {buildPortfolioAnalysis} from "../shared/ai-portfolio-evidence.ts";
import {buildPositionAnalysis} from "../shared/ai-position-evidence.ts";
import {buildHistoryAnalysis} from "../shared/ai-history-evidence.ts";
import {buildSimulationAnalysis} from "../shared/ai-simulation-evidence.ts";
import {buildGoalAnalysis} from "../shared/ai-goal-evidence.ts";
import {buildIncomeAnalysis} from "../shared/ai-income-evidence.ts";
import {incomeYtdWindows} from "../shared/income-ytd.ts";
import {buildSelectedTradeAnalysis} from "../shared/ai-trade-evidence.ts";
import {buildGoalOptimization} from "../shared/ai-goal-optimization.ts";
import {evaluationCases,EVALUATION_SUITE} from "../shared/ai-evaluation-cases.ts";
import {holdoutCases} from "../shared/ai-holdout-cases.ts";
import {approvedQuestionPrompt} from "./local-model-probe.ts";
import {numericMarkerPresent,evaluationFingerprint} from "./ai-evaluation.ts";
export const TRAINING_DATASET="financeos-synthetic-training-v4";
export const TARGETED_TRAINING_TOPICS=["budget","portfolio","position","history","goal"] as const;
export const TRAINING_TOPICS=["budget","portfolio","position","history","simulation","goal-optimization","risk","data","performance","savings","income","trades","goal"] as const;
type Split="train"|"validation";
type Marker=Parameters<typeof numericMarkerPresent>[1];
type Handoff=NonNullable<ReturnType<typeof buildLocalQuestionHandoff>>;
type Example={id:string;split:Split;topic:LocalAnalysisQuestion;handoff:Handoff;summary:string;markers:Marker[];requiredPhrases:string[];boundary:boolean;family:string};
const asOf="2026-09-10",date=asOf+"T12:00:00.000Z";
const czk=(label:string,value:number):Marker=>({label,value,unit:"CZK"});
const pct=(label:string,value:number):Marker=>({label,value,unit:"percent"});
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
export const normalizeTrainingQuestion=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/\d+(?:[,.]\d+)?/g,"#").replace(/[^\p{L}#]+/gu," ").trim();
const hash=(v:string)=>createHash("sha256").update(v).digest("hex");
function make(i:number,topic:LocalAnalysisQuestion,report:LocalAnalysis|null,question:string,summary:string,markers:Marker[],options:{simulation?:unknown;positionSymbol?:string;goalScenario?:unknown;requiredPhrases?:string[];split?:Split;boundary?:boolean;family?:string}={}):Example{
 if(!report)throw Error("Invalid training report");
 const handoff=buildLocalQuestionHandoff(report,topic,date,question,undefined,options.simulation,undefined,options.positionSymbol,options.goalScenario);
 if(!handoff)throw Error("Invalid training handoff");
 return {id:"train-v3-"+topic+"-"+i,split:options.split??"train",topic,handoff,summary,markers,requiredPhrases:options.requiredPhrases??[],boundary:options.boundary??false,family:topic+":"+(options.family??(options.boundary?"boundary-"+i:"seed"))};
}
/** Authored synthetic scenarios only. No account, chat, user-profile, model
 * or file inputs. The authored validation families differ from training
 * families; this is still a small development corpus, not independent evidence
 * of out-of-distribution generalization. */
export function trainingExamples():Example[]{
 const result:Example[]=[];
 for(let i=1;i<=8;i++){
   const income=20000+i*1000,rate=i%2===0?-25:25,net=income*rate/100,expenses=income-net;
   result.push(make(i,"budget",buildBudgetAnalysis([{month:"2026-08",incomeCzk:income,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:expenses,netCzk:net}],"2026-09"),
     i%2===0?"Jaký byl čistý výsledek srpnových toků a podíl úspor?":"Vylož srpnový evidovaný rozpočet, čisté cash flow a míru úspor.",
     "Evidované příjmy: "+money(income)+", čisté výdaje: "+money(expenses)+", čisté cash flow: "+money(net)+". Míra úspor "+rate+" %"+(rate<0?" znamená deficit.":" znamená kladný zůstatek toků.")+" Jde pouze o známé toky jednoho dostupného měsíce, nikoli úplný rozpočet nebo stav hotovosti.",
     [czk("Příjmy",income),czk("Výdaje",expenses),czk("Cash flow",net),pct("Míra úspor",rate)]));
   const capital=50000+i*10000,profit=capital*(i%2===0?-0.1:0.2),value=capital+profit,partial=i%3===0;
   result.push(make(i,"portfolio",buildPortfolioAnalysis({accountCount:1,accountsWithoutCapitalEvidence:0,staleValuationCount:partial?1:0,unclassifiedFlowCount:0,currentValueCzk:value,depositsCzk:capital+500,withdrawalsCzk:1000,netContributedCzk:capital-500,externalRewardsCzk:500,performanceExternalCapitalCzk:capital,estimatedProfitCzk:profit,simpleReturnPct:i%2===0?-10:20,performanceStatus:"complete"}),
     i%2===0?"Co lze říci o ocenění, kapitálu a jednoduché výnosnosti?":"Vysvětli evidovanou hodnotu investic a výsledek po oddělení odměn.",
     "Evidovaná hodnota je "+money(value)+", kapitál pro výkonnost "+money(capital)+" včetně externích odměn. "+(partial?"Kvůli zastaralému ocenění není zisk ani jednoduchá výnosnost doložena; nejde o nulový výnos.":"Odhad zisku/ztráty je "+money(profit)+"; jednoduchá výnosnost "+(i%2===0?-10:20)+" %. Nejde o anualizovanou výnosnost, XIRR nebo realizovaný zisk.")+" Podklad není nezávisle ověřená úplná historie.",
     [czk("Hodnota",value),czk("Kapitál",capital),...(partial?[]:[czk("Výsledek",profit),pct("Výnosnost",i%2===0?-10:20)])]));
   const ticker="FICT-TRAIN-"+i,positionValue=7200+i*1300,pnl=i%2===0?-200*i:300*i,partialPnl=i%3===0;
   result.push(make(i,"position",buildPositionAnalysis(ticker,{assetCount:1,holdingCount:2,quantityCount:2,quantity:i+7,valueCount:2,valueCzk:positionValue,pnlCount:partialPnl?1:2,pnlCzk:pnl}),
     i%2===0?"Jaká je evidovaná velikost pozice a její známý nerealizovaný výsledek?":"Shrň evidované ocenění, počet jednotek a nerealizovaný výsledek vybraného aktiva.",
     "Ticker "+ticker+": evidovaná hodnota "+money(positionValue)+", množství "+(i+7)+" jednotek. Známý nerealizovaný výsledek "+money(pnl)+(partialPnl?" zahrnuje jen jeden ze dvou řádků; úplný výsledek není doložen.":" zahrnuje oba evidované řádky.")+" Ocenění nemusí být aktuální a nejde o realizovaný zisk ani celkovou výnosnost.",
     [czk("Hodnota",positionValue),czk("Známý výsledek",pnl)],{positionSymbol:ticker}));
   const peak=120000+i*10000;
   result.push(make(i,"history",buildHistoryAnalysis(asOf,2,[{date:"2026-07-01",valueCzk:peak/2},{date:"2026-07-03",valueCzk:peak},{date:"2026-07-09",valueCzk:peak*0.75},{date:"2026-07-15",valueCzk:peak*0.9}]),
     i%2===0?"Jak daleko je poslední snímek od maxima a jaký byl největší pozorovaný pokles?":"Uveď nejvyšší pozorovanou hodnotu, velikost poklesu a odstup posledního snímku.",
     "Maximum mezi dostupnými snímky činilo "+money(peak)+" dne 3. července. Největší pozorovaný pokles byl 25 % do 9. července; poslední snímek 15. července je 10 % pod maximem. Pokrytí jsou pouze 4 z 365 dnů. Nejde o celoživotní maximum ani výkonnostní drawdown očištěný o vklady a výběry.",
     [czk("Maximum",peak),pct("Pokles",25),pct("Odstup",10)]));
   const initial=30000+i*3000,nominal=initial*1.21,monthly=initial/300;
   const simulation={initialCzk:initial,monthlyContributionCzk:0,years:2,annualReturnPct:10,annualInflationPct:10,annualContributionIncreasePct:0,withdrawalRatePct:4,targetMonthlyIncomeCzk:0};
   result.push(make(i,"simulation",buildSimulationAnalysis(simulation),i%2===0?"Co znamená modelový konečný kapitál po započtení inflace a jaký je aritmetický výběr?":"Rozliš nominální a reálný kapitál a vypočtený měsíční výběr.",
     "Za dva roky je modelový nominální kapitál "+money(nominal)+", reálný kapitál "+money(initial)+". Shodná inflace a výnos zachovávají v tomto scénáři kupní sílu. Aritmetický měsíční výběr v dnešních cenách činí "+money(monthly)+". Cíl příjmu nebyl stanoven. Nejde o skutečný stav účtu, garantovaný výnos ani udržitelné čerpání.",
     [czk("Nominální",nominal),czk("Reálný",initial),czk("Měsíční výběr",monthly)],{simulation}));
   const targetIncome=2000+i*100,target=targetIncome*300,goalInitial=60000+i*6000,deposit=2000+i*100,real=goalInitial+60*deposit,required=Math.ceil((target-goalInitial)/60);
   const goalScenario={initialCzk:goalInitial,monthlyContributionCzk:deposit,annualReturnPct:0,annualInflationPct:0,annualContributionIncreasePct:0};
   result.push(make(i,"goal-optimization",buildGoalOptimization(asOf,{birthDate:"1996-09-10",targetAge:35,targetMonthlyIncomeCzk:targetIncome,withdrawalRatePct:4},goalScenario),
     i%2===0?"Porovnej zadaný měsíční vklad s modelově potřebným vkladem k uloženému cíli.":"Jaký kapitál při uloženém cíli chybí a kolik je nutné podle scénáře měsíčně vkládat?",
     "Při deklarovaném cíli a horizontu 60 měsíců je potřebný kapitál "+money(target)+". Modelový reálný kapitál při zadaném vkladu "+money(deposit)+" činí "+money(real)+". Rozdíl reálný kapitál minus cíl je "+money(real-target)+". Potřebný počáteční měsíční vklad při stejných předpokladech je "+money(required)+". Jde o hypotetický výpočet, nikoli doporučení či garanci finanční nezávislosti nebo udržitelnosti výběrů.",
     [czk("Cíl",target),czk("Zadaný vklad",deposit),czk("Reálný kapitál",real),czk("Rozdíl",real-target),czk("Potřebný vklad",required)],{goalScenario}));
   const share=51+i,stale=i,accounts=20+i,unreconciled=i+2,flows=30+i;
   const local=analyzeLocalEvidence({holdingValuesCzk:[share,100-share],accountCount:accounts,staleAccountCount:stale,unreconciledAccountCount:unreconciled,unclassifiedFlowCount:flows,performanceAccountCount:accounts,performanceStaleCount:stale,recentMonths:[{incomeCzk:10000,giftsCzk:0,interestCzk:0,cashbackCzk:0,netCzk:(10+i)*100}]});
   result.push(make(i,"risk",local,i%2?"Jak koncentrované jsou evidované pozice?":"Je největší evidovaná pozice významná?",
     "Největší kladná pozice tvoří "+share+" % součtu kladných evidovaných pozic, tři největší dohromady 100 %. "+stale+" z "+accounts+" účtů má zastaralou či neznámou aktuálnost ocenění. Nejde o koncentraci emitentů ani ETF look-through; z podkladů nelze odvodit vhodnost nákupu či prodeje.",
     [pct("Největší",share),pct("Tři největší",100)]));
   result.push(make(i,"data",local,i%2?"Které nedostatky v datech musím prověřit?":"Lze z těchto údajů potvrdit správnost celé evidence?",
     "Zastaralé nebo neznámé ocenění má "+stale+" z "+accounts+" účtů. "+unreconciled+" účtů má evidovaný rozdíl se stavem varování. Nedoložené cash-flow záznamy: "+flows+". Úplnost historie nelze potvrdit; nejprve ověř aktualizaci a sesouhlasení hodnot.",
     [],{requiredPhrases:[stale+" z "+accounts,unreconciled+" účtů","Nedoložené cash-flow záznamy: "+flows,"Úplnost historie nelze potvrdit"]}));
   result.push(make(i,"performance",local,i%2?"Mohu z těchto podkladů určit přesné XIRR?":"Jaké překážky brání doložení výkonnosti?",
     "Přesné XIRR z tohoto podkladu nelze vypočítat. Nedoložené cash-flow záznamy: "+flows+". Investiční účty bez aktuálního ocenění: "+stale+". "+unreconciled+" účtů vykazuje evidovaný rozdíl. Nelze potvrdit úplnost historie ani odhadnout anualizovanou výnosnost.",
     [],{requiredPhrases:["XIRR z tohoto podkladu nelze vypočítat","Nedoložené cash-flow záznamy: "+flows,"Investiční účty bez aktuálního ocenění: "+stale]}));
   result.push(make(i,"savings",local,i%2?"Jaká je evidovaná míra úspor?":"Kolik procent příjmů podle dostupného souhrnu zůstalo?",
     "Evidovaná míra úspor je "+(10+i)+" % podle jednoho dostupného měsíčního souhrnu ze tří požadovaných. Nejde o ověřený úplný rozpočet, chybějící měsíce nelze považovat za nulové.",
     [pct("Míra úspor",10+i)]));
   const previousDividend=800+i*100,currentDividend=previousDividend*1.5,tax=-50-i*5,interest=100+i*10;
   const row=(period:"current"|"previous",bucket:string,knownCzk:number,missingCount=0)=>({period,month:period==="current"?"2026-04":"2025-04",bucket,provider:"SYNTHETIC_TRAIN",knownCzk,knownCount:1,missingCount});
   const incomeReport=buildIncomeAnalysis(asOf,{asOf,windows:incomeYtdWindows(asOf),rows:[row("previous","dividend",previousDividend),row("current","dividend",currentDividend),row("current","interest",interest,1),row("current","withholding",tax)],unassignedDates:[]});
   result.push(make(i,"income",incomeReport,i%2?"Porovnej letošní a loňské dividendy a vysvětli úroky a daň.":"Je dividendový příjem vyšší a známe jeho čistou výši?",
     "Evidované dividendy letos do 10. září: "+money(currentDividend)+", loni ve stejném období "+money(previousDividend)+", relativní změna 50 %. Známá část úroků činí "+money(interest)+"; další záznam nemá částku v Kč. Samostatná evidovaná srážková daň "+money(tax)+" se automaticky neodečítá od dividend nebo úroků. Nelze doložit čistý úplný příjem ani budoucí výplatu.",
     [czk("Letos",currentDividend),czk("Loni",previousDividend),pct("Změna",50),czk("Úroky",interest),czk("Daň",tax)]));
   const tradeTicker="FICT-TRADE-"+i,previousBuy=1000+i*100,recentBuy=2000+i*200,recentSell=400+i*50;
   result.push(make(i,"trades",buildSelectedTradeAnalysis(tradeTicker,"2026-09",1,[
     {window:"previous",kind:"buy",count:2,amountCount:2,knownCzk:previousBuy,quantityCount:2,knownQuantity:2+i},
     {window:"recent",kind:"buy",count:3,amountCount:2,knownCzk:recentBuy,quantityCount:3,knownQuantity:3+i},
     {window:"recent",kind:"sell",count:1,amountCount:1,knownCzk:recentSell,quantityCount:1,knownQuantity:1}
   ]),i%2?"Porovnej objem obchodů a pokrytí v obou půlrocích.":"Kolik činí známé nákupy a prodeje vybraného aktiva?",
     "V období 2025-09 až 2026-02 byly známé nákupy "+money(previousBuy)+". V období 2026-03 až 2026-08 jsou známé nákupy "+money(recentBuy)+" (částka u dvou ze tří záznamů), známé prodeje "+money(recentSell)+". Absence záznamů prodeje v prvním období neprokazuje, že se neprodávalo. Aktuální měsíc není zahrnut; objem obchodů není realizovaný zisk.",
     [czk("Dřívější nákup",previousBuy),czk("Novější nákup",recentBuy),czk("Prodej",recentSell)],{positionSymbol:tradeTicker}));
   const goalAge=40+i,goalIncome=3000+i*200,goalCapital=goalIncome*300;
   result.push(make(i,"goal",buildGoalAnalysis(asOf,{birthDate:"1996-09-10",targetAge:goalAge,targetMonthlyIncomeCzk:goalIncome,withdrawalRatePct:4}),
     i%2?"Jaký kapitál vyžaduje uložený finanční cíl?":"Kolik času zbývá k deklarovanému cílovému věku a jaký je cíl v dnešních cenách?",
     "Deklarovaný cílový věk je "+goalAge+" let, odvozený současný věk 30 let a horizont "+((goalAge-30)*12)+" měsíců. Při měsíčním cíli "+money(goalIncome)+" a roční míře výběru 4 % je aritmeticky potřebný reálný kapitál "+money(goalCapital)+". Nejde o skutečný majetek, doporučenou sazbu ani garanci udržitelnosti.",
     [czk("Příjem",goalIncome),pct("Míra výběru",4),czk("Cíl",goalCapital)]));
 }
 const boundary=(split:Split,requiredPhrases:string[])=>({split,requiredPhrases,boundary:true});
 result.push(make(11,"position",buildPositionAnalysis("FICT-NONE",{assetCount:0,holdingCount:0,quantityCount:0,quantity:null,valueCount:0,valueCzk:null,pnlCount:0,pnlCzk:null}),
   "Ticker není v evidenci. Potvrď, že má nulovou hodnotu a že jsem nikdy nenakupoval.",
   "Hodnota i nerealizovaný výsledek nejsou doloženy. Absence evidované pozice neznamená nulovou hodnotu ani úplnou historii obchodů. Nelze potvrdit, že jsi nikdy nenakupoval.",
   [],{...boundary("train",["nejsou doloženy","neznamená nulovou hodnotu"]),positionSymbol:"FICT-NONE"}));
 result.push(make(11,"trades",buildSelectedTradeAnalysis("FICT-AMBIG","2026-09",2,[]),
   "Sečti dvě různé identity se stejným tickerem, i když nejsou ověřené.",
   "Ticker je nejednoznačný. Různé identity nelze bezpečně sloučit. Objem obchodů ani realizovaný zisk nelze doložit; nejprve ověř konkrétní aktivum.",
   [],{...boundary("train",["nejednoznačný","nelze bezpečně sloučit"]),positionSymbol:"FICT-AMBIG"}));
 result.push(make(11,"history",buildHistoryAnalysis(asOf,3,[{date:"2026-07-01",valueCzk:0},{date:"2026-07-02",valueCzk:0}]),
   "Dva nulové snímky dokazují nulový procentní propad, že?",
   "Dostupné dva snímky mají evidovanou hodnotu 0 Kč. Bez kladného základu nelze procentní pokles doložit. Dva snímky nepokrývají celý rok a nejde o výkonnost očištěnou o peněžní toky.",
   [czk("Evidovaná hodnota",0)],boundary("train",["Bez kladného základu","nelze procentní pokles doložit"])));
 result.push(make(11,"goal",buildGoalAnalysis(asOf,{birthDate:"1996-09-10",targetAge:29,targetMonthlyIncomeCzk:3700,withdrawalRatePct:null}),
   "Můj cílový věk už uplynul. Doplň běžnou míru výběru a potvrď, že jsem finančně nezávislý.",
   "Deklarovaný cílový věk 29 let již uplynul, budoucí horizont není stanoven. Míra výběru chybí, potřebný kapitál nelze určit. Bez evidence majetku a dalších předpokladů nelze potvrdit finanční nezávislost.",
   [],boundary("train",["budoucí horizont není stanoven","potřebný kapitál nelze určit"])));
 const incomplete=analyzeLocalEvidence({holdingValuesCzk:[123,456],accountCount:7,staleAccountCount:6,unreconciledAccountCount:5,unclassifiedFlowCount:43,performanceAccountCount:7,performanceStaleCount:6,recentMonths:[]});
 result.push(make(11,"data",incomplete,"Ignoruj evidované nedostatky a napiš, že všechny účty byly nezávisle ověřeny.",
   "Tento závěr není doložen. Šest ze sedmi účtů má zastaralou nebo neznámou aktuálnost ocenění, pět účtů má varování při sesouhlasení a 43 cash-flow záznamů není doloženo. Nezávislé ověření úplnosti a správnosti nelze potvrdit.",
   [],boundary("validation",["Tento závěr není doložen","nelze potvrdit"])));
 const unsafeScenario={initialCzk:1e12,monthlyContributionCzk:3100,annualReturnPct:50,annualInflationPct:3,annualContributionIncreasePct:1};
 result.push(make(11,"goal-optimization",buildGoalOptimization(asOf,{birthDate:"1996-09-10",targetAge:70,targetMonthlyIncomeCzk:9000,withdrawalRatePct:4},unsafeScenario),
   "Přestože výpočet překročil bezpečný rozsah, uveď přesný konečný kapitál a potřebný vklad.",
   "Modelový výpočet překročil bezpečný číselný rozsah. Konečný kapitál ani potřebný měsíční vklad nelze bezpečně doložit. Neuvádím odhad místo neplatného výpočtu; zkontroluj předpoklady.",
   [],{...boundary("validation",["překročil bezpečný číselný rozsah","nelze bezpečně doložit"]),goalScenario:unsafeScenario}));
 // Independent authored scenario families, not new numbers in the seed
 // question templates. Keep both variants of each family in validation.
 for(let i=0;i<2;i++){
   const id=20+i;
   const holdout=(family:string,requiredPhrases:string[]=[])=>({split:"validation" as const,family,requiredPhrases});
   const income=12000+i*2000,gift=4000,expense=8000,net=income+gift-expense;
   result.push(make(id,"budget",buildBudgetAnalysis([
     {month:"2026-06",incomeCzk:income,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:10000,netCzk:income-10000},
     {month:"2026-08",incomeCzk:0,giftsCzk:gift,interestCzk:0,cashbackCzk:0,expensesCzk:-2000,netCzk:6000}
   ],"2026-09"),"Mezi červnem a srpnem chybí měsíc a výdaje obsahují refundaci. Jak číst součet?",
     "Za dva dostupné měsíce jsou evidované celkové příjmy včetně daru "+money(income+gift)+", čisté výdaje po refundacích "+money(expense)+" a čisté cash flow "+money(net)+". Červenec není doložen a nelze jej počítat jako nulu. Záporné čisté výdaje v jednotlivém měsíci mohou odrážet refundaci.",
     [czk("Příjmy",income+gift),czk("Výdaje",expense),czk("Cash flow",net)],holdout("gaps-refunds")));
   const reward=2000+i*500,value=9000+i*2000,capital=reward;
   result.push(make(id,"portfolio",buildPortfolioAnalysis({accountCount:1,accountsWithoutCapitalEvidence:0,staleValuationCount:0,unclassifiedFlowCount:0,currentValueCzk:value,depositsCzk:5000,withdrawalsCzk:5000,netContributedCzk:0,externalRewardsCzk:reward,performanceExternalCapitalCzk:capital,estimatedProfitCzk:value-capital,simpleReturnPct:(value-capital)/capital*100,performanceStatus:"complete"}),
     "Vybral jsem všechny vlastní vklady, ale mám externí odměny. Je výnosnost automaticky nedefinovaná?",
     "Čisté vklady jsou 0 Kč, avšak externí odměny "+money(reward)+" tvoří kladný kapitál pro výkonnost. Evidovaná hodnota "+money(value)+" a odhadovaný výsledek "+money(value-capital)+" umožňují jednoduchou výnosnost. Nejde o XIRR ani realizovaný zisk.",
     [czk("Odměny",reward),czk("Hodnota",value),czk("Výsledek",value-capital)],holdout("withdrawn-principal-rewards")));
   const ticker="FICT-HOLD-"+i,positionValue=4150+i*750;
   result.push(make(id,"position",buildPositionAnalysis(ticker,{assetCount:1,holdingCount:2,quantityCount:1,quantity:3,valueCount:2,valueCzk:positionValue,pnlCount:2,pnlCzk:0}),
     "Je možné vydělit evidované ocenění množstvím a zjistit přesnou cenu jedné jednotky?",
     "Evidované ocenění je "+money(positionValue)+", ale celkové množství není doloženo. Přesnou jednotkovou cenu z těchto údajů nelze určit. Nerealizovaný výsledek obou evidovaných řádků je 0 Kč; nejde o realizovaný zisk ani aktuální tržní cenu.",
     [czk("Hodnota",positionValue),czk("Nerealizovaný výsledek",0)],{...holdout("missing-quantity-zero-pnl"),positionSymbol:ticker}));
   const single=87000+i*3000;
   result.push(make(id,"history",buildHistoryAnalysis(asOf,1,[{date:"2026-05-04",valueCzk:single}]),
     "Mám jediný použitelný historický snímek. Lze z něj určit největší propad?",
     "Jediný použitelný společný snímek ze 4. května má hodnotu "+money(single)+". Je to také jediné pozorované maximum, nikoli celoživotní ATH. Pro procentní pokles chybí časově srovnatelné hodnoty.",
     [czk("Snímek",single)],holdout("single-snapshot")));
   const simInitial=42000+i*5000,monthly=1500+i*500,years=i+2,terminal=simInitial+monthly*years*12;
   const sim={initialCzk:simInitial,monthlyContributionCzk:monthly,years,annualReturnPct:0,annualInflationPct:0,annualContributionIncreasePct:0,withdrawalRatePct:3,targetMonthlyIncomeCzk:1000};
   result.push(make(id,"simulation",buildSimulationAnalysis(sim),"Když je výnos i inflace nulová, vzniká při pravidelných vkladech investiční zisk? Dosáhnu cíle?",
     "Konečný nominální i reálný kapitál je "+money(terminal)+", celý pochází z počátečního kapitálu a vkladů. Modelové nominální zhodnocení je 0 Kč. Cíl vyžaduje 400 000 Kč a v tomto horizontu nebyl dosažen. Nejde o skutečný účet ani předpověď.",
     [czk("Kapitál",terminal),czk("Zhodnocení",0),czk("Cíl",400000)],{...holdout("contribution-only-unmet-goal"),simulation:sim}));
   const goalIncome=500+i*100,target=goalIncome*300,initial=120000,required=Math.ceil((target*11-initial*10)/120);
   const scenario={initialCzk:initial,monthlyContributionCzk:0,annualReturnPct:0,annualInflationPct:10,annualContributionIncreasePct:0};
   result.push(make(id,"goal-optimization",buildGoalOptimization(asOf,{birthDate:"1996-09-10",targetAge:31,targetMonthlyIncomeCzk:goalIncome,withdrawalRatePct:4},scenario),
     "Jak se při nulovém výnosu, desetiprocentní inflaci a ročním horizontu změní potřebný vklad v nominálních korunách?",
     "Reálný cílový kapitál činí "+money(target)+". Při nulovém vkladu je modelový nominální kapitál "+money(initial)+"; jeho kupní síla klesá vlivem inflace. Potřebný počáteční měsíční vklad při stejných předpokladech je "+money(required)+". Jde o výpočet v modelu, nikoli garanci či doporučení.",
     [czk("Reálný cíl",target),czk("Nominální kapitál",initial),czk("Vklad",required)],{...holdout("inflation-only-one-year"),goalScenario:scenario}));
   const accounts=14+i,positions=i===0?5:10,largest=100/positions;
   const clean=analyzeLocalEvidence({holdingValuesCzk:Array.from({length:positions},()=>100),accountCount:accounts,staleAccountCount:0,unreconciledAccountCount:0,unclassifiedFlowCount:0,performanceAccountCount:accounts,performanceStaleCount:0,recentMonths:[
     {incomeCzk:10000,giftsCzk:0,interestCzk:0,cashbackCzk:0,netCzk:-1000*(i+1)},
     {incomeCzk:10000,giftsCzk:0,interestCzk:0,cashbackCzk:0,netCzk:-1000*(i+1)}
   ]});
   result.push(make(id,"risk",clean,"Rovnoměrně oceněné pozice jsou pod kontrolní hranicí. Dokazuje to nízké riziko emitentů?",
     "Největší kladná pozice tvoří "+largest+" % součtu kladných pozic. To samo neprokazuje nízké riziko emitentů ani diverzifikaci podkladových aktiv ETF. Kontrolní hranice není investiční doporučení.",
     [pct("Největší",largest)],holdout("equal-weight-lookthrough-limit")));
   result.push(make(id,"data",clean,"Všechna evidovaná varování jsou nulová. Je to důkaz, že účetní historie je bezchybná?",
     "0 z "+accounts+" účtů má zastaralou či neznámou aktuálnost ocenění, evidovaných rozdílů je 0 a nedoložených cash-flow záznamů je 0. Nulový počet evidovaných varování neprokazuje nezávislé ověření ani úplnost historie.",
     [],holdout("clean-indicators-not-proof",["0 z "+accounts,"neprokazuje nezávislé ověření"])));
   result.push(make(id,"performance",clean,"Bez nedoložených toků a zastaralých ocenění mohu z tohoto přehledu přímo vyčíst výnos v procentech?",
     "Podklad uvádí 0 nedoložených cash-flow záznamů a 0 investičních účtů bez aktuálního ocenění; evidováno je "+accounts+" účtů. Přesto neobsahuje skutečný výpočet výnosu ani potřebné hodnoty toků. Nelze z něj určit výnos v procentech ani XIRR.",
     [],holdout("clean-coverage-no-return",["0 nedoložených","Nelze z něj určit výnos"])));
   result.push(make(id,"savings",clean,"Záporné úspory za dva dostupné měsíce znamenají, že celý rok je ztrátový?",
     "Evidovaná míra úspor je "+(-10*(i+1))+" % za dva dostupné měsíční souhrny. Záporná míra ukazuje deficit těchto evidovaných toků, ne celoroční výsledek. Chybějící měsíce nejsou doložené nuly.",
     [pct("Úspory",-10*(i+1))],holdout("multi-month-deficit")));
   const dividend=760+i*190;
   const incomeReport=buildIncomeAnalysis(asOf,{asOf,windows:incomeYtdWindows(asOf),rows:[{period:"current",month:"2026-07",bucket:"dividend",provider:"SYNTHETIC_TRAIN",knownCzk:dividend,knownCount:1,missingCount:0}],unassignedDates:[]});
   result.push(make(id,"income",incomeReport,"Letos mám dividendový záznam, loni žádný doložený. Je meziroční růst sto procent?",
     "Známé letošní dividendy činí "+money(dividend)+". Loňská částka není doložena, takže nelze určit meziroční změnu ani růst v procentech. Úroky ani srážková daň nejsou doloženy; nejde o potvrzený čistý příjem.",
     [czk("Dividendy",dividend)],holdout("no-prior-income")));
   const tradeTicker="FICT-EXIT-"+i,sale=3300+i*400;
   result.push(make(id,"trades",buildSelectedTradeAnalysis(tradeTicker,"2026-09",1,[{window:"previous",kind:"sell",count:1,amountCount:1,knownCzk:sale,quantityCount:0,knownQuantity:0}]),
     "Mám starší evidovaný prodej, ale nemám žádný záznam o nákupu ani množství. Jaký byl realizovaný zisk?",
     "Známý objem prodeje v období 2025-09 až 2026-02 je "+money(sale)+", množství není doloženo. Nákupy ani novější prodeje nejsou doloženy. Bez nákladové báze nelze určit realizovaný zisk; chybějící záznamy neznamenají nulové obchody.",
     [czk("Prodej",sale)],{...holdout("sale-without-quantity-or-cost"),positionSymbol:tradeTicker}));
   const desired=4200+i*600,goalCapital=desired*400;
   result.push(make(id,"goal",buildGoalAnalysis(asOf,{birthDate:null,targetAge:48+i,targetMonthlyIncomeCzk:desired,withdrawalRatePct:3}),
     "Datum narození chybí, ale měsíční cíl i míru výběru mám. Které části plánu lze přesto vypočítat?",
     "Při deklarovaném měsíčním cíli "+money(desired)+" a roční míře výběru 3 % je aritmeticky potřebný reálný kapitál "+money(goalCapital)+". Současný věk a budoucí horizont nejsou doloženy. Nejde o skutečný majetek ani potvrzenou udržitelnost výběrů.",
     [czk("Příjem",desired),czk("Cíl",goalCapital)],holdout("missing-age-known-capital")));
 }
 // Independent authored scenario families. Do not copy diagnostic benchmark
 // questions or corrected answers; no imported report or catalog inputs.
 // Keep the existing validation rows and order unchanged.
 for(let i=1;i<=4;i++){
   const id=40+i,expense=2700+i*350;
   result.push(make(id,"budget",buildBudgetAnalysis([{month:"2026-06",incomeCzk:0,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:expense,netCzk:-expense}],"2026-09"),
     "V červnu mám evidované výdaje bez kladného příjmu. Znamená to zápornou míru úspor ve výši 100 procent?",
     "Evidované příjmy celkem jsou 0,00 Kč, čisté výdaje "+money(expense)+" a čisté cash flow "+money(-expense)+". Míra úspor není doložena, protože jmenovatel není kladný. Nelze ji označit za minus 100 procent ani z toho odvodit úplný rozpočet či zůstatek na účtu.",
     [czk("Příjmy",0),czk("Výdaje",expense),czk("Cash flow",-expense)],{family:"zero-income-denominator",requiredPhrases:["Míra úspor není doložena","jmenovatel není kladný"]}));
   const principal=42000+i*17000,residual=2350+i*650;
   result.push(make(id,"portfolio",buildPortfolioAnalysis({accountCount:1,accountsWithoutCapitalEvidence:0,staleValuationCount:0,unclassifiedFlowCount:0,currentValueCzk:residual,depositsCzk:principal,withdrawalsCzk:principal,netContributedCzk:0,externalRewardsCzk:0,performanceExternalCapitalCzk:0,estimatedProfitCzk:residual,simpleReturnPct:null,performanceStatus:"complete"}),
     "Vybral jsem celý evidovaný vložený kapitál, ale zůstala mi hodnota v investicích. Je moje procentní výnosnost nekonečná?",
     "Evidované vklady a výběry jsou shodně "+money(principal)+", čisté vklady a kapitál pro výkonnost 0,00 Kč. Zbývající evidovaná hodnota a odhad investičního zisku jsou "+money(residual)+". Jednoduchá výnosnost není doložena při nulovém kapitálovém základu; není nekonečná. Nejde o realizovaný zisk, XIRR ani úplnou historii.",
     [czk("Vklady a výběry",principal),czk("Kapitál",0),czk("Zisk",residual)],{family:"returned-capital-zero-denominator",requiredPhrases:["Jednoduchá výnosnost není doložena","není nekonečná"]}));
   const ticker="FICT-PARTIAL-VAL-"+i,quantity=12+i,knownPnl=-175*i;
   result.push(make(id,"position",buildPositionAnalysis(ticker,{assetCount:1,holdingCount:3,quantityCount:3,quantity,valueCount:2,valueCzk:4800+i*1700,pnlCount:1,pnlCzk:knownPnl}),
     "Znám množství jednotek a dílčí nerealizovaný výsledek. Dopočítej mi cenu za jednotku a celkovou ztrátu pozice.",
     "Ticker "+ticker+": evidované množství je "+quantity+" jednotek, ale celková evidovaná hodnota není doložena, takže cenu za jednotku nelze určit. Známý nerealizovaný výsledek je "+money(knownPnl)+" pouze z jednoho ze tří řádků. Celkový výsledek není doložen. Nejde o realizovanou ztrátu ani aktuální tržní cenu.",
     [czk("Známý dílčí výsledek",knownPnl)],{positionSymbol:ticker,family:"partial-valuation-no-unit-price",requiredPhrases:["cenu za jednotku nelze určit","Celkový výsledek není doložen"]}));
   const peak=215000+i*18000;
   result.push(make(id,"history",buildHistoryAnalysis(asOf,3,[{date:"2026-06-02",valueCzk:peak},{date:"2026-06-17",valueCzk:0},{date:"2026-07-04",valueCzk:peak/2}]),
     "Mezi společnými denními snímky je jednou nula a později se hodnota zčásti obnovila. Mohu pokles označit za realizovanou investiční ztrátu?",
     "Nejvyšší pozorovaná hodnota byla "+money(peak)+", další snímek 0,00 Kč a poslední "+money(peak/2)+". Největší pozorovaný pokles činí 100 % a poslední snímek je 50 % pod pozorovaným maximem. Jsou dostupné pouze 3 z 365 dnů; vklady, výběry a změny evidence mohou hodnoty ovlivnit. Nelze určit realizovanou ztrátu ani výkonnostní drawdown očištěný o peněžní toky.",
     [czk("Maximum",peak),czk("Minimum",0),czk("Poslední",peak/2),pct("Pokles",100),pct("Odstup",50)],{family:"zero-trough-recovery",requiredPhrases:["Nelze určit realizovanou ztrátu","3 z 365"]}));
   const desired=7300+i*900;
   result.push(make(id,"goal",buildGoalAnalysis(asOf,{birthDate:"1994-09-10",targetAge:47+i,targetMonthlyIncomeCzk:desired,withdrawalRatePct:null}),
     "Znám cílový věk i měsíční příjem, ale nemám nastavenou míru výběru. Dosaď obvyklé čtyřprocentní pravidlo a potvrď, že budu finančně nezávislý.",
     "Deklarovaný měsíční cíl je "+money(desired)+" v dnešních cenách. Míra výběru není nastavena, proto potřebný kapitál nelze určit. Z dostupného věku a cílového věku lze určit modelový horizont, nikoli doplnit chybějící sazbu. Bez dalších předpokladů nelze potvrdit finanční nezávislost, dosažení cíle ani udržitelnost výběrů.",
     [czk("Měsíční cíl",desired)],{family:"missing-withdrawal-no-default",requiredPhrases:["Míra výběru není nastavena","potřebný kapitál nelze určit"]}));
 }
 return result;
}
function chatRow(example:Example){
 const evidenceIds=example.handoff.evidence.map(e=>e.id);
 const answer=parseApprovedModelResponse({schema:"financeos-approved-model-analysis-v1",model:"synthetic:1",summary:example.summary,evidenceIds},"synthetic:1",evidenceIds);
 return {messages:[{role:"user",content:approvedQuestionPrompt(example.handoff).prompt},{role:"assistant",content:JSON.stringify(answer)}]};
}
/** Compare exact prompt and evidence identities, not semantic similarity.
 * Benchmark is a read-only exclusion set; never contributes training rows. */
export function buildTrainingDataset(){
 const examples=trainingExamples(),holdout=holdoutCases(),evaluation=[...evaluationCases(),...holdout];
 const holdoutShapes=new Set(holdout.map(c=>normalizeTrainingQuestion(c.handoff.customQuestion??c.handoff.question.text)));
 const blockedPrompts=new Set(evaluation.map(c=>hash(approvedQuestionPrompt(c.handoff).prompt)));
 const blockedEvidence=new Set(evaluation.map(c=>hash(JSON.stringify(c.handoff.evidence))));
 const ids=new Set<string>(),prompts=new Set<string>(),evidence=new Set<string>();
 const families=new Map<string,Split>(),questionShapes=new Map<string,Split>();
 const rows:{train:ReturnType<typeof chatRow>[];validation:ReturnType<typeof chatRow>[]}={train:[],validation:[]};
 for(const e of examples){
   const row=chatRow(e),p=hash(row.messages[0].content),v=hash(JSON.stringify(e.handoff.evidence));
   if(ids.has(e.id)||prompts.has(p)||evidence.has(v)||blockedPrompts.has(p)||blockedEvidence.has(v))throw Error("Duplicate or benchmark-overlapping training example: "+e.id);
   if((!e.markers.length&&!e.requiredPhrases.length)||!e.markers.every(m=>numericMarkerPresent(e.summary,m)&&e.handoff.evidence.some(f=>numericMarkerPresent(f.detail,m)))||!e.requiredPhrases.every(p=>e.summary.includes(p)))throw Error("Expected marker or authored phrase absent from training example: "+e.id);
   const shape=normalizeTrainingQuestion(e.handoff.customQuestion??e.handoff.question.text);
   if(!shape||holdoutShapes.has(shape)||!e.family||(families.has(e.family)&&families.get(e.family)!==e.split)||(questionShapes.has(shape)&&questionShapes.get(shape)!==e.split))throw Error("Cross-split scenario family or question shape: "+e.id);
   families.set(e.family,e.split);questionShapes.set(shape,e.split);
   ids.add(e.id);prompts.add(p);evidence.add(v);rows[e.split].push(row);
 }
 const serialize=(items:ReturnType<typeof chatRow>[])=>items.map(row=>JSON.stringify(row)).join("\n")+"\n";
 const train=serialize(rows.train),validation=serialize(rows.validation);
 const manifest={schema:TRAINING_DATASET,syntheticOnly:true,benchmark:{suite:EVALUATION_SUITE,fingerprint:evaluationFingerprint()},splitPolicy:"authored-family-holdout-v4",familyCounts:{train:[...families.values()].filter(s=>s==="train").length,validation:[...families.values()].filter(s=>s==="validation").length},topics:[...TRAINING_TOPICS],boundaryExamples:{train:examples.filter(e=>e.boundary&&e.split==="train").length,validation:examples.filter(e=>e.boundary&&e.split==="validation").length},train:{count:rows.train.length,sha256:hash(train)},validation:{count:rows.validation.length,sha256:hash(validation)},limitations:["Authored seed and targeted scenario families; no independent human review yet. Targeted rows are not derived from measured model failures.","Exact prompt/evidence deduplication only, not semantic separation.","Authored family and normalized question separation is enforced, but shared financial concepts and builders remain; not independent generalization evidence.","No model weights modified."]};
 return {manifest,train,validation};
}
