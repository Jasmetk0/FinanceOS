import {createHash} from "node:crypto";
import {buildLocalQuestionHandoff,parseApprovedModelResponse,type LocalAnalysis,type LocalAnalysisQuestion} from "../shared/local-analysis.ts";
import {buildBudgetAnalysis} from "../shared/ai-budget-evidence.ts";
import {buildPortfolioAnalysis} from "../shared/ai-portfolio-evidence.ts";
import {buildPositionAnalysis} from "../shared/ai-position-evidence.ts";
import {buildHistoryAnalysis} from "../shared/ai-history-evidence.ts";
import {buildSimulationAnalysis} from "../shared/ai-simulation-evidence.ts";
import {buildGoalOptimization} from "../shared/ai-goal-optimization.ts";
import {evaluationCases,EVALUATION_SUITE} from "../shared/ai-evaluation-cases.ts";
import {approvedQuestionPrompt} from "./local-model-probe.ts";
import {numericMarkerPresent,evaluationFingerprint} from "./ai-evaluation.ts";
export const TRAINING_DATASET="financeos-synthetic-training-v1";
export const TRAINING_TOPICS=["budget","portfolio","position","history","simulation","goal-optimization"] as const;
type Split="train"|"validation";
type Marker=Parameters<typeof numericMarkerPresent>[1];
type Handoff=NonNullable<ReturnType<typeof buildLocalQuestionHandoff>>;
type Example={id:string;split:Split;topic:LocalAnalysisQuestion;handoff:Handoff;summary:string;markers:Marker[]};
const asOf="2026-09-10",date=asOf+"T12:00:00.000Z";
const czk=(label:string,value:number):Marker=>({label,value,unit:"CZK"});
const pct=(label:string,value:number):Marker=>({label,value,unit:"percent"});
const money=(n:number)=>n.toLocaleString("cs-CZ",{minimumFractionDigits:2,maximumFractionDigits:2})+" Kč";
const hash=(v:string)=>createHash("sha256").update(v).digest("hex");
function make(i:number,topic:LocalAnalysisQuestion,report:LocalAnalysis|null,question:string,summary:string,markers:Marker[],options:{simulation?:unknown;positionSymbol?:string;goalScenario?:unknown}={}):Example{
 if(!report)throw Error("Invalid training report");
 const handoff=buildLocalQuestionHandoff(report,topic,date,question,undefined,options.simulation,undefined,options.positionSymbol,options.goalScenario);
 if(!handoff)throw Error("Invalid training handoff");
 return {id:"train-v1-"+topic+"-"+i,split:i<=8?"train":"validation",topic,handoff,summary,markers};
}
/** Authored synthetic scenarios only. No account, chat, user-profile, model
 * or file inputs. Hold out indices 9–10 within each family, not entire families.
 * This is a seed corpus, not evidence of out-of-distribution generalization. */
export function trainingExamples():Example[]{
 const result:Example[]=[];
 for(let i=1;i<=10;i++){
   const income=20000+i*1000,rate=i%2===0?-25:25,net=income*rate/100,expenses=income-net;
   result.push(make(i,"budget",buildBudgetAnalysis([{month:"2026-08",incomeCzk:income,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:expenses,netCzk:net}],"2026-09"),
     "Vylož srpnový evidovaný rozpočet, čisté cash flow a míru úspor.",
     "Evidované příjmy: "+money(income)+", čisté výdaje: "+money(expenses)+", čisté cash flow: "+money(net)+". Míra úspor "+rate+" %"+(rate<0?" znamená deficit.":" znamená kladný zůstatek toků.")+" Jde pouze o známé toky jednoho dostupného měsíce, nikoli úplný rozpočet nebo stav hotovosti.",
     [czk("Příjmy",income),czk("Výdaje",expenses),czk("Cash flow",net),pct("Míra úspor",rate)]));
   const capital=50000+i*10000,profit=capital*(i%2===0?-0.1:0.2),value=capital+profit,partial=i%3===0;
   result.push(make(i,"portfolio",buildPortfolioAnalysis({accountCount:1,accountsWithoutCapitalEvidence:0,staleValuationCount:partial?1:0,unclassifiedFlowCount:0,currentValueCzk:value,depositsCzk:capital+500,withdrawalsCzk:1000,netContributedCzk:capital-500,externalRewardsCzk:500,performanceExternalCapitalCzk:capital,estimatedProfitCzk:profit,simpleReturnPct:i%2===0?-10:20,performanceStatus:"complete"}),
     "Vysvětli evidovanou hodnotu investic a výsledek po oddělení odměn.",
     "Evidovaná hodnota je "+money(value)+", kapitál pro výkonnost "+money(capital)+" včetně externích odměn. "+(partial?"Kvůli zastaralému ocenění není zisk ani jednoduchá výnosnost doložena; nejde o nulový výnos.":"Odhad zisku/ztráty je "+money(profit)+"; jednoduchá výnosnost "+(i%2===0?-10:20)+" %. Nejde o anualizovanou výnosnost, XIRR nebo realizovaný zisk.")+" Podklad není nezávisle ověřená úplná historie.",
     [czk("Hodnota",value),czk("Kapitál",capital),...(partial?[]:[czk("Výsledek",profit),pct("Výnosnost",i%2===0?-10:20)])]));
   const ticker="FICT-TRAIN-"+i,positionValue=7200+i*1300,pnl=i%2===0?-200*i:300*i,partialPnl=i%3===0;
   result.push(make(i,"position",buildPositionAnalysis(ticker,{assetCount:1,holdingCount:2,quantityCount:2,quantity:i+7,valueCount:2,valueCzk:positionValue,pnlCount:partialPnl?1:2,pnlCzk:pnl}),
     "Shrň evidované ocenění, počet jednotek a nerealizovaný výsledek vybraného aktiva.",
     "Ticker "+ticker+": evidovaná hodnota "+money(positionValue)+", množství "+(i+7)+" jednotek. Známý nerealizovaný výsledek "+money(pnl)+(partialPnl?" zahrnuje jen jeden ze dvou řádků; úplný výsledek není doložen.":" zahrnuje oba evidované řádky.")+" Ocenění nemusí být aktuální a nejde o realizovaný zisk ani celkovou výnosnost.",
     [czk("Hodnota",positionValue),czk("Známý výsledek",pnl)],{positionSymbol:ticker}));
   const peak=120000+i*10000;
   result.push(make(i,"history",buildHistoryAnalysis(asOf,2,[{date:"2026-07-01",valueCzk:peak/2},{date:"2026-07-03",valueCzk:peak},{date:"2026-07-09",valueCzk:peak*0.75},{date:"2026-07-15",valueCzk:peak*0.9}]),
     "Uveď nejvyšší pozorovanou hodnotu, velikost poklesu a odstup posledního snímku.",
     "Maximum mezi dostupnými snímky činilo "+money(peak)+" dne 3. července. Největší pozorovaný pokles byl 25 % do 9. července; poslední snímek 15. července je 10 % pod maximem. Pokrytí jsou pouze 4 z 365 dnů. Nejde o celoživotní maximum ani výkonnostní drawdown očištěný o vklady a výběry.",
     [czk("Maximum",peak),pct("Pokles",25),pct("Odstup",10)]));
   const initial=30000+i*3000,nominal=initial*1.21,monthly=initial/300;
   const simulation={initialCzk:initial,monthlyContributionCzk:0,years:2,annualReturnPct:10,annualInflationPct:10,annualContributionIncreasePct:0,withdrawalRatePct:4,targetMonthlyIncomeCzk:0};
   result.push(make(i,"simulation",buildSimulationAnalysis(simulation),"Rozliš nominální a reálný kapitál a vypočtený měsíční výběr.",
     "Za dva roky je modelový nominální kapitál "+money(nominal)+", reálný kapitál "+money(initial)+". Shodná inflace a výnos zachovávají v tomto scénáři kupní sílu. Aritmetický měsíční výběr v dnešních cenách činí "+money(monthly)+". Cíl příjmu nebyl stanoven. Nejde o skutečný stav účtu, garantovaný výnos ani udržitelné čerpání.",
     [czk("Nominální",nominal),czk("Reálný",initial),czk("Měsíční výběr",monthly)],{simulation}));
   const targetIncome=2000+i*100,target=targetIncome*300,goalInitial=60000+i*6000,deposit=2000+i*100,real=goalInitial+60*deposit,required=Math.ceil((target-goalInitial)/60);
   const goalScenario={initialCzk:goalInitial,monthlyContributionCzk:deposit,annualReturnPct:0,annualInflationPct:0,annualContributionIncreasePct:0};
   result.push(make(i,"goal-optimization",buildGoalOptimization(asOf,{birthDate:"1996-09-10",targetAge:35,targetMonthlyIncomeCzk:targetIncome,withdrawalRatePct:4},goalScenario),
     "Jaký kapitál při uloženém cíli chybí a kolik je nutné podle scénáře měsíčně vkládat?",
     "Při deklarovaném cíli a horizontu 60 měsíců je potřebný kapitál "+money(target)+". Modelový reálný kapitál při zadaném vkladu "+money(deposit)+" činí "+money(real)+". Rozdíl reálný kapitál minus cíl je "+money(real-target)+". Potřebný počáteční měsíční vklad při stejných předpokladech je "+money(required)+". Jde o hypotetický výpočet, nikoli doporučení či garanci finanční nezávislosti nebo udržitelnosti výběrů.",
     [czk("Cíl",target),czk("Zadaný vklad",deposit),czk("Reálný kapitál",real),czk("Rozdíl",real-target),czk("Potřebný vklad",required)],{goalScenario}));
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
 const examples=trainingExamples(),evaluation=evaluationCases();
 const blockedPrompts=new Set(evaluation.map(c=>hash(approvedQuestionPrompt(c.handoff).prompt)));
 const blockedEvidence=new Set(evaluation.map(c=>hash(JSON.stringify(c.handoff.evidence))));
 const ids=new Set<string>(),prompts=new Set<string>(),evidence=new Set<string>();
 const rows:{train:ReturnType<typeof chatRow>[];validation:ReturnType<typeof chatRow>[]}={train:[],validation:[]};
 for(const e of examples){
   const row=chatRow(e),p=hash(row.messages[0].content),v=hash(JSON.stringify(e.handoff.evidence));
   if(ids.has(e.id)||prompts.has(p)||evidence.has(v)||blockedPrompts.has(p)||blockedEvidence.has(v))throw Error("Duplicate or benchmark-overlapping training example");
   if(!e.markers.length||!e.markers.every(m=>numericMarkerPresent(e.summary,m)&&e.handoff.evidence.some(f=>numericMarkerPresent(f.detail,m))))throw Error("Expected marker absent from training example: "+e.id);
   ids.add(e.id);prompts.add(p);evidence.add(v);rows[e.split].push(row);
 }
 const serialize=(items:ReturnType<typeof chatRow>[])=>items.map(row=>JSON.stringify(row)).join("\n")+"\n";
 const train=serialize(rows.train),validation=serialize(rows.validation);
 const manifest={schema:TRAINING_DATASET,syntheticOnly:true,benchmark:{suite:EVALUATION_SUITE,fingerprint:evaluationFingerprint()},splitPolicy:"within-family-fixed-indices-v1",topics:[...TRAINING_TOPICS],train:{count:rows.train.length,sha256:hash(train)},validation:{count:rows.validation.length,sha256:hash(validation)},limitations:["Authored seed corpus; no independent human review yet.","Exact prompt/evidence deduplication only, not semantic separation.","Validation shares scenario families with training; not independent generalization evidence.","No model weights modified."]};
 return {manifest,train,validation};
}
