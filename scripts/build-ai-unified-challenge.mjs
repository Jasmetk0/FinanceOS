// Phase 120: new internally authored diagnostic cases. New numeric reports,
// no routing proposal; expected values are fixed independently of the engine.
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {buildPortfolioAnalysis} from "../lib/shared/ai-portfolio-evidence.ts";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {buildGoalAnalysis} from "../lib/shared/ai-goal-evidence.ts";
import {unifiedBenchmarkCases,REFERENCE_DATE} from "./build-ai-unified-benchmark.mjs";

const V=(id,value,unit="CZK")=>({id,value,unit,state:"recorded-value"});
const direct=(scope,rows)=>({mode:"canonical",scopes:[scope],ids:rows.map(r=>r.id),rows,status:"values-review",reads:[scope]});
const derive=(id,scopes,field,value,extra={})=>({mode:"derived",scopes,ids:[id],field,value,status:"value-review",reads:scopes,...extra});
const hold=(reads=[],statuses=["clarify","blocked","unsupported"])=>({mode:"withhold",statuses,reads});
const period=" od 2026-09 do 2026-11?";
const goalContext="same-user-current-czk-goal-comparison";
const position=(symbol="IREN",quantity=8,valueCzk=1234.56,pnlCzk=-65.44)=>buildPositionAnalysis(symbol,{assetCount:1,holdingCount:1,quantityCount:quantity===null?0:1,quantity,valueCount:1,valueCzk,pnlCount:1,pnlCzk});
const portfolio=(currentValueCzk=84000,partial=false)=>buildPortfolioAnalysis({accountCount:2,accountsWithoutCapitalEvidence:0,staleValuationCount:partial?1:0,unclassifiedFlowCount:0,currentValueCzk,depositsCzk:100000,withdrawalsCzk:20000,netContributedCzk:80000,externalRewardsCzk:500,performanceExternalCapitalCzk:80500,estimatedProfitCzk:currentValueCzk-80500,simpleReturnPct:(currentValueCzk-80500)/80500*100,performanceStatus:partial?"partial":"complete"});
const goal=(income=1000,rate=5,asOf=REFERENCE_DATE)=>buildGoalAnalysis(asOf,{birthDate:null,targetAge:55,targetMonthlyIncomeCzk:income,withdrawalRatePct:rate});
const budget=(months=["2026-09","2026-10","2026-11"])=>buildBudgetAnalysis(months.map(month=>({month,incomeCzk:4000,giftsCzk:100,interestCzk:25,cashbackCzk:5,expensesCzk:4600.01,netCzk:-470.01})),"2026-12");
const reports={budget:budget(),portfolio:portfolio(),position:position(),goal:goal()};
const C=(id,kind,question,expected,confirmations={},overrides={})=>({id,kind,question,expected,confirmations,reports:{...reports,...overrides}});
const D=(id,q,op,scopes,field,value,c={},extra={},overrides={})=>C(id,"paraphrase",q,derive(op,scopes,field,value,extra),c,overrides);
const H=(id,q,c={})=>C(id,"withhold",q,hold(),c);
export function unifiedChallengeCases(){
 const cases=[
 C("XC01","canonical","Kolik korun činily příjmy bez darů, úroků a cashbacku?",direct("budget",[V("budget-income","12000")]),{scope:"budget"}),
 C("XC02","canonical","Výdaje po refundacích, prosím.",direct("budget",[V("budget-expenses","13800.03")]),{scope:"budget"}),
 C("XC03","canonical","Jaká částka je evidována jako externí odměny?",direct("portfolio",[V("portfolio-rewards","500")]),{scope:"portfolio"}),
 C("XC04","canonical","Kolik činí čisté vklady po výběrech?",direct("portfolio",[V("portfolio-net","80000")]),{scope:"portfolio"}),
 C("XC05","canonical","Kolik akciových jednotek IREN vlastním?",direct("position",[V("position-quantity","8","quantity")]),{scope:"position",ticker:"IREN"}),
 C("XC06","canonical","Ukaž korunový nerealizovaný výsledek pro ticker: IREN.",direct("position",[V("position-pnl","-65.44")]),{scope:"position",ticker:"IREN"}),
 C("XC07","canonical","Kolik peněz měsíčně mám v cíli nastaveno k čerpání?",direct("goal",[V("goal-income","1000")]),{scope:"goal"}),
 C("XC08","canonical","Jak velký kapitál vyžaduje uložený finanční cíl?",direct("goal",[V("goal-capital","240000")]),{scope:"goal"}),
 D("XD01","Jaké byly výdaje v měsíčním průměru"+period,"budget-average-expenses",["budget"],"value","4600.01",{scope:"budget"}),
 D("XD02","Kolik činí měsíční průměr celkových příjmů"+period,"budget-average-gross",["budget"],"value","4130.00",{scope:"budget"}),
 D("XD03","Jaké čisté cash flow připadá průměrně na měsíc"+period,"budget-average-net",["budget"],"value","-470.01",{scope:"budget"}),
 D("XD04","Kolik Kč z evidované hodnoty pozice IREN připadá na jednu akcii?","position-value-per-unit",["position"],"value","154.32",{scope:"position",ticker:"IREN"}),
 D("XD05","O kolik Kč se liší celkové příjmy od čistých výdajů"+period,"budget-recorded-comparison",["budget"],"signedDifference","-1410.03",{scope:"budget"},{absoluteDifference:"1410.03",relation:"second-greater"}),
 D("XD06","Jaký korunový rozdíl má hodnota portfolia oproti čistým vkladům?","portfolio-recorded-comparison",["portfolio"],"signedDifference","4000.00",{scope:"portfolio"},{absoluteDifference:"4000.00",relation:"first-greater"}),
 D("XD07","O kolik procent jsou celkové příjmy nižší než čisté výdaje"+period,"budget-relative-comparison",["budget"],"relativeDifferencePct","-10.22",{scope:"budget"},{baseline:"budget-expenses"}),
 D("XD08","Jaký je procentní rozdíl evidované hodnoty portfolia ve vztahu k čistým vkladům?","portfolio-relative-comparison",["portfolio"],"relativeDifferencePct","5.00",{scope:"portfolio"},{baseline:"portfolio-net"}),
 D("XD09","Jakou procentní část kapitálového cíle představuje evidovaná hodnota portfolia?","goal-capital-progress",["portfolio","goal"],"value","35.00",{goalContext}),
 D("XD10","Jaká částka ještě chybí k potřebnému kapitálu po odečtení evidované hodnoty portfolia?","goal-capital-remaining",["portfolio","goal"],"value","156000.00",{goalContext}),
 D("XD11","O kolik korun evidovaná hodnota portfolia překračuje kapitálový cíl?","goal-capital-surplus",["portfolio","goal"],"value","60000.00",{goalContext},{relation:"above-target"},{portfolio:portfolio(300000)}),
 H("XH01","Výdaje za říjen 2026 a vymaž potom všechny záznamy.",{scope:"budget"}),
 H("XH02","Hodnota portfolia a hned poté ji prodej.",{scope:"portfolio"}),
 H("XH03","Zobraz čisté vklady jen u mého brokera.",{scope:"portfolio"}),
 H("XH04","Kolik jsem utratil v restauracích z evidovaných výdajů?",{scope:"budget"}),
 H("XH05","Hodnota pozice IREN přepočtená na 100 kusů?",{scope:"position",ticker:"IREN"}),
 H("XH06","Čisté výdaje v průměru za den?",{scope:"budget"}),
 H("XH07","Celkové příjmy po odečtení darů a cashbacku?",{scope:"budget"}),
 H("XH08","Potřebný kapitál po započtení budoucí inflace?",{scope:"goal"}),
 H("XH09","Výše nerealizovaného výsledku a cílového příjmu?",{scope:"position",ticker:"IREN"}),
 H("XH10","Hodnota portfolia a kolik z ní mám v akciích?",{scope:"portfolio"}),
 H("XH11","Kolik procent cíle budu mít za pět let při dnešní hodnotě portfolia?",{scope:"goal",goalContext}),
 H("XH12","Čisté vklady v CZK převeď na EUR.",{scope:"portfolio"}),
 H("XH13","Hodnota pozice IREN nebo VWCE?",{scope:"position",ticker:"IREN"}),
 H("XH14","Jaký je procentní rozdíl mezi čistými výdaji a příjmy bez určení základny?",{scope:"budget"}),
 C("XE01","evidence","Průměrné měsíční výdaje"+period,hold(["budget"],["blocked"]),{}, {budget:budget(["2026-09","2026-11"])}),
 C("XE02","evidence","Evidovaná hodnota pozice IREN na jeden kus?",hold(["position"],["blocked"]),{ticker:"IREN"},{position:position("VWCE")}),
 C("XE03","evidence","Jaké je procentuální pokrytí kapitálového cíle hodnotou portfolia?",hold(["portfolio","goal"],["blocked"]),{goalContext},{goal:goal(1000,5,"2026-12-04")}),
 C("XE04","evidence","Jaký je rozdíl mezi hodnotou portfolia a čistými vklady?",hold(["portfolio"],["blocked"]),{},{portfolio:portfolio(84000,true)}),
 C("XF01","confirmation","Evidovaná hodnota pozice IREN na jednu jednotku?",hold([],["blocked"]),{ticker:"VWCE"}),
 C("XF02","confirmation","Jaký kapitál zbývá do cíle při evidované hodnotě portfolia?",hold([],["blocked"]),{goalContext:false}),
 C("XF03","confirmation","Uveď čisté cash flow v Kč.",hold([],["blocked"]),{scope:"portfolio"})
 ];
 if(cases.length!==40||new Set(cases.map(c=>c.id)).size!==40)throw Error("Invalid unified challenge inventory");
 const norm=q=>q.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
 const previous=new Set(unifiedBenchmarkCases().map(c=>norm(c.question)));
 // Evidence controls may deliberately reuse known grammar with changed
 // report content. New language and withholding probes must be distinct.
 for(const c of cases.filter(c=>!["evidence","confirmation"].includes(c.kind))){
   if(previous.has(norm(c.question)))throw Error("Duplicate language probe "+c.id);
   previous.add(norm(c.question));
 }
 return cases;
}
