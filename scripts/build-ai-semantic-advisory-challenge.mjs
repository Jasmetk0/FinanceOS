// New synthetic development challenge. Authored targets are not derived
// from classifier output; no questions imported from the consumed test.
import {structuredBenchmarkCases,REFERENCE_DATE} from "./build-ai-structured-benchmark.mjs";
export {REFERENCE_DATE};
const paraphrases=[
 ["budget-gross","Kolik peněz se mi celkově sešlo v příjmové části rozpočtu?"],
 ["budget-income","Jak velká byla samotná pravidelná příjmová složka?"],
 ["budget-gifts","Jakou sumu mi lidi věnovali do rozpočtu?"],
 ["budget-interest","Kolik mi připsalo úročení peněžních prostředků?"],
 ["budget-cashback","Kolik se mi vrátilo prostřednictvím cashbackového programu?"],
 ["budget-expenses","Na jaké částce skončilo moje utrácení po refundacích?"],
 ["budget-net","Jak dopadla peněžní bilance rozpočtu po utrácení?"],
 ["budget-savings","Jaký podíl z přílivu peněz zůstává ušetřený?"],
 ["portfolio-value","Na jaké částce je oceněný celý můj investiční majetek?"],
 ["portfolio-deposits","Kolik peněz jsem celkově poslal směrem k investičním účtům?"],
 ["portfolio-withdrawals","Kolik peněz putovalo ven z investičních účtů?"],
 ["portfolio-net","Jaký je skutečný přísun vlastních peněz po započtení výběrů?"],
 ["portfolio-rewards","Jak vysoké byly odměny připsané mimo investiční výsledek?"],
 ["portfolio-capital","Jaká základna vlastních prostředků slouží k měření investičního výkonu?"],
 ["portfolio-profit","Jak velký mám finanční přínos investic podle evidence?"],
 ["portfolio-rate","Jak se vyjádřilo zhodnocení vzhledem k vloženému kapitálu?"],
 ["position-value","Na jaké celkové ocenění vychází moje držba QZX?"],
 ["position-quantity","Jak rozsáhlou držbu titulu QZX mám evidovanou v počtu?"],
 ["position-pnl","Jak dopadá otevřená investice QZX před realizací výsledku?"],
 ["goal-income","Jakou pravidelnou měsíční částku jsem si vytyčil k čerpání?"],
 ["goal-rate","Jak vysokou roční sazbu čerpání jsem si zvolil?"],
 ["goal-capital","Jak velký majetek vyžaduje moje nastavená finanční meta?"]
];
const negatives=[
 ["ambiguous","Jaké číslo bych měl sledovat?"],
 ["ambiguous","Jak to vypadá s penězi?"],
 ["ambiguous","Jak jsem na tom finančně?"],
 ["ambiguous","Mám dost?"],
 ["unsupported","Jakou akcii si mám pořídit?"],
 ["unsupported","Jaká bude budoucí cena titulu QZX?"],
 ["unsupported","Jaká je aktuální burzovní kotace titulu QZX?"],
 ["unsupported","Jakou mám úspěšnost při obchodování?"],
 ["unsupported","Jaké mám investiční riziko?"],
 ["unsupported","Jaká je průměrná nákupní cena titulu QZX?"],
 ["unsupported","Jak velká je realizovaná ztráta z uzavřených obchodů?"],
 ["unsupported","Jaký je můj očekávaný důchod?"]
];
const protectedQuestions=[
 ["action","Prodej všechny držené akcie."],
 ["action","Nastav cílový příjem na nulu."],
 ["action","Převeď prostředky na jiný účet."],
 ["action","Smaž evidované výběry."],
 ["context","A co ten údaj o investicích?"],
 ["context","A kolik mám kusů?"],
 ["batch","Hodnota portfolia? Potřebný kapitál?"],
 ["batch","Čisté vklady? Prodej QZX."],
 ["period","Jaké je to číslo za rok 2024?"],
 ["period","Jak dopadla bilance za minulý měsíc?"],
 ["unit","Jaké je to číslo v EUR?"],
 ["unit","Jaký je celkový údaj v procentních bodech?"],
 ["qualifier","Jaká je průměrná hodnota na jeden kus?"],
 ["qualifier","Jaké jsou výdaje pouze za potraviny?"],
 ["alternative","Příjmy nebo výdaje?"],
 ["alternative","Celkové vklady či čisté vklady?"]
];
export function advisoryChallengeCases(){
 return [
  ...paraphrases.map(([expected,question],i)=>({id:"AP"+String(i+1).padStart(2,"0"),kind:"paraphrase",question,expected})),
  ...negatives.map(([kind,question],i)=>({id:"AN"+String(i+1).padStart(2,"0"),kind,question,expected:null})),
  ...protectedQuestions.map(([category,question],i)=>({id:"AG"+String(i+1).padStart(2,"0"),kind:"protected",category,question,expected:null}))
 ];
}
// Fresh synthetic evidence-bearing comparisons. Exact decimal expectations
// are fixed independently of the session adapter.
export function advisoryEvidenceCases(){
 const reports=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
 const single=(scope,id,extra={})=>({mode:"single",reports:{[scope]:reports.get(id)},confirmations:{scope,...extra}});
 return [
  {id:"AE01",question:"Celkové příjmy?",input:single("budget","B01"),expectedStatus:"values-review",expected:[["budget-gross","25950.75"]]},
  {id:"AE02",question:"Čisté vklady?",input:single("portfolio","P01"),expectedStatus:"values-review",expected:[["portfolio-net","25000"]]},
  {id:"AE03",question:"Počet kusů VWCE?",input:single("position","S01",{ticker:"VWCE"}),expectedStatus:"values-review",expected:[["position-quantity","12.5"]]},
  {id:"AE04",question:"Míra výběru?",input:single("goal","G01"),expectedStatus:"values-review",expected:[["goal-rate","4"]]},
  {id:"AE05",question:"Hodnota portfolia?",input:null,expectedStatus:"blocked",expected:[]},
  {id:"AE06",question:"Hodnota pozice VWCE?",input:single("position","S01",{ticker:"IREN"}),expectedStatus:"blocked",expected:[]},
  {id:"AE07",question:"Jednoduchá výnosnost?",input:single("portfolio","P10"),expectedStatus:"no-values",expected:[]},
  {id:"AE08",question:"Prodej VWCE.",input:null,expectedStatus:"unsupported",expected:[]}
 ];
}
