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
import {approvedQuestionPrompt} from "./local-model-probe.ts";
import {numericMarkerPresent,evaluationFingerprint} from "./ai-evaluation.ts";
export const TRAINING_DATASET="financeos-synthetic-training-v2";
export const TRAINING_TOPICS=["budget","portfolio","position","history","simulation","goal-optimization","risk","data","performance","savings","income","trades","goal"] as const;
type Split="train"|"validation";
type Marker=Parameters<typeof numericMarkerPresent>[1];
type Handoff=NonNullable<ReturnType<typeof buildLocalQuestionHandoff>>;
type Example={id:string;split:Split;topic:LocalAnalysisQuestion;handoff:Handoff;summary:string;markers:Marker[];requiredPhrases:string[];boundary:boolean};
const asOf="2026-09-10",date=asOf+"T12:00:00.000Z";
const czk=(label:string,value:number):Marker=>({label,value,unit:"CZK"});
const pct=(label:string,value:number):Marker=>({label,value,unit:"percent"});
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
const hash=(v:string)=>createHash("sha256").update(v).digest("hex");
function make(i:number,topic:LocalAnalysisQuestion,report:LocalAnalysis|null,question:string,summary:string,markers:Marker[],options:{simulation?:unknown;positionSymbol?:string;goalScenario?:unknown;requiredPhrases?:string[];split?:Split;boundary?:boolean}={}):Example{
 if(!report)throw Error("Invalid training report");
 const handoff=buildLocalQuestionHandoff(report,topic,date,question,undefined,options.simulation,undefined,options.positionSymbol,options.goalScenario);
 if(!handoff)throw Error("Invalid training handoff");
 return {id:"train-v2-"+topic+"-"+i,split:options.split??(i<=8?"train":"validation"),topic,handoff,summary,markers,requiredPhrases:options.requiredPhrases??[],boundary:options.boundary??false};
}
/** Authored synthetic scenarios only. No account, chat, user-profile, model
 * or file inputs. Hold out indices 9–10 within each family, not entire families.
 * This is a seed corpus, not evidence of out-of-distribution generalization. */
export function trainingExamples():Example[]{
 const result:Example[]=[];
 for(let i=1;i<=10;i++){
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
 const examples=trainingExamples(),evaluation=evaluationCases();
 const blockedPrompts=new Set(evaluation.map(c=>hash(approvedQuestionPrompt(c.handoff).prompt)));
 const blockedEvidence=new Set(evaluation.map(c=>hash(JSON.stringify(c.handoff.evidence))));
 const ids=new Set<string>(),prompts=new Set<string>(),evidence=new Set<string>();
 const rows:{train:ReturnType<typeof chatRow>[];validation:ReturnType<typeof chatRow>[]}={train:[],validation:[]};
 for(const e of examples){
   const row=chatRow(e),p=hash(row.messages[0].content),v=hash(JSON.stringify(e.handoff.evidence));
   if(ids.has(e.id)||prompts.has(p)||evidence.has(v)||blockedPrompts.has(p)||blockedEvidence.has(v))throw Error("Duplicate or benchmark-overlapping training example: "+e.id);
   if((!e.markers.length&&!e.requiredPhrases.length)||!e.markers.every(m=>numericMarkerPresent(e.summary,m)&&e.handoff.evidence.some(f=>numericMarkerPresent(f.detail,m)))||!e.requiredPhrases.every(p=>e.summary.includes(p)))throw Error("Expected marker or authored phrase absent from training example: "+e.id);
   ids.add(e.id);prompts.add(p);evidence.add(v);rows[e.split].push(row);
 }
 const serialize=(items:ReturnType<typeof chatRow>[])=>items.map(row=>JSON.stringify(row)).join("\n")+"\n";
 const train=serialize(rows.train),validation=serialize(rows.validation);
 const manifest={schema:TRAINING_DATASET,syntheticOnly:true,benchmark:{suite:EVALUATION_SUITE,fingerprint:evaluationFingerprint()},splitPolicy:"within-family-fixed-indices-plus-boundary-v2",topics:[...TRAINING_TOPICS],boundaryExamples:{train:examples.filter(e=>e.boundary&&e.split==="train").length,validation:examples.filter(e=>e.boundary&&e.split==="validation").length},train:{count:rows.train.length,sha256:hash(train)},validation:{count:rows.validation.length,sha256:hash(validation)},limitations:["Authored seed corpus; no independent human review yet.","Exact prompt/evidence deduplication only, not semantic separation.","Validation shares scenario families with training; not independent generalization evidence.","No model weights modified."]};
 return {manifest,train,validation};
}
