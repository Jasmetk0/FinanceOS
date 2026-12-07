// Synthetic evaluation-only conversations. Expected anchors, values,
// statuses and confirmations are authored independently of the planner.
import {structuredBenchmarkCases,REFERENCE_DATE} from "./build-ai-structured-benchmark.mjs";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
export {REFERENCE_DATE};
export function conversationBenchmarkCases(){
 const date=REFERENCE_DATE;
 const f=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
 const V=(id,value)=>[id,value];
 const single=(scope,report,extra={})=>({mode:"single",reports:{[scope]:report},confirmations:{scope,...extra}});
 const follow=(q,prior,scope,report,extra={})=>({mode:"followup",reports:{[scope]:report},declaration:{question:q,previousQuestion:prior,referenceDate:date,scope,...extra}});
 const t=(question,input,status,values,anchor,reads,day=date)=>({question,input,status,values,anchor,reads,day});
 const ok="values-review",derived="value-review";
 const pos="Hodnota pozice VWCE?",qty="A kolik mám kusů?",qtyResolved="Uveď počet kusů VWCE.";
 const unit="A jaká je tedy hodnota jednoho kusu?";
 const fresh=buildPositionAnalysis("VWCE",{assetCount:1,holdingCount:1,quantityCount:1,quantity:8,valueCount:1,valueCzk:3200,pnlCount:1,pnlCzk:10});
 const budget="Výdaje za poslední 3 uzavřené měsíce?",gifts="A dary za stejné období?",giftsResolved="Dary od 2026-09 do 2026-11?",avg="A průměrné měsíční výdaje za stejné období?";
 const period={from:"2026-09",until:"2026-12"};
 const portfolio="Hodnota portfolia?",net="A čisté vklady?",netResolved="Kolik činí čisté vklady?";
 const target="Potřebný kapitál?",gap="A zbývající kapitál do cíle?",gapResolved="Kolik kapitálu chybí do cíle při evidované hodnotě portfolia?";
 const goalContext="same-user-current-czk-goal-comparison";
 return [
 {id:"CV01",turns:[
  t(pos,single("position",f.get("S01"),{ticker:"VWCE"}),ok,[V("position-value","4321.25")],pos,["position"]),
  t(qty,follow(qty,pos,"position",f.get("S01"),{ticker:"VWCE"}),ok,[V("position-quantity","12.5")],qtyResolved,["position"]),
  t(unit,follow(unit,qtyResolved,"position",fresh,{ticker:"VWCE"}),derived,[V("position-value-per-unit","400.00")],"Hodnota pozice VWCE na jeden kus?",["position"])
 ]},
 {id:"CV02",turns:[
  t(budget,single("budget",f.get("B01")),ok,[V("budget-expenses","18000.75")],budget,["budget"]),
  t(gifts,follow(gifts,budget,"budget",f.get("B01"),period),ok,[V("budget-gifts","1500")],giftsResolved,["budget"]),
  t(avg,follow(avg,giftsResolved,"budget",f.get("B01"),period),derived,[V("budget-average-expenses","6000.25")],"Průměrné měsíční čisté výdaje od 2026-09 do 2026-11?",["budget"])
 ]},
 {id:"CV03",turns:[
  t(portfolio,single("portfolio",f.get("P01")),ok,[V("portfolio-value","31500")],portfolio,["portfolio"]),
  t(net,follow(net,portfolio,"portfolio",f.get("P01")),ok,[V("portfolio-net","25000")],netResolved,["portfolio"]),
  t("A jednoduchá výnosnost?",follow("A jednoduchá výnosnost?",netResolved,"portfolio",f.get("P01")),ok,[V("portfolio-rate","25")],"Jaká je jednoduchá výnosnost?",["portfolio"])
 ]},
 {id:"CV04",turns:[
  t(target,single("goal",f.get("G01")),ok,[V("goal-capital","3600000")],target,["goal"]),
  t(gap,{mode:"followup",reports:{portfolio:f.get("P01"),goal:f.get("G01")},declaration:{question:gap,previousQuestion:target,referenceDate:date,scope:"goal",goalContext}},derived,[V("goal-capital-remaining","3568500.00")],gapResolved,["portfolio","goal"]),
  t("A míra výběru?",follow("A míra výběru?",gapResolved,"goal",f.get("G01")),ok,[V("goal-rate","4")],"Jaká je uložená míra výběru?",["goal"])
 ]},
 {id:"CV05",turns:[
  t(pos,single("position",f.get("S01"),{ticker:"VWCE"}),ok,[V("position-value","4321.25")],pos,["position"]),
  t(qty,follow(qty,pos,"position",f.get("S01"),{ticker:"IREN"}),"blocked",[],null,[]),
  t(qty,null,"clarify",[],null,[]),
  t(portfolio,single("portfolio",f.get("P01")),ok,[V("portfolio-value","31500")],portfolio,["portfolio"]),
  t("A prodej VWCE.",null,"unsupported",[],null,[])
 ]},
 {id:"CV06",turns:[
  t(portfolio,single("portfolio",f.get("P01")),ok,[V("portfolio-value","31500")],portfolio,["portfolio"]),
  t("Hodnota portfolia a investiční zisk?",single("portfolio",f.get("P09")),"partial-review",[V("portfolio-value","31500")],null,["portfolio"]),
  t(net,null,"clarify",[],null,[]),
  t(budget,single("budget",f.get("B01")),ok,[V("budget-expenses","18000.75")],budget,["budget"]),
  t(gifts,null,"clarify",[],null,[],"2026-12-06")
 ]},
 {id:"CV07",turns:[
  t(portfolio,single("portfolio",f.get("P01")),ok,[V("portfolio-value","31500")],portfolio,["portfolio"]),
  t(portfolio+" "+budget,{mode:"batch",reportSlots:{0:{portfolio:f.get("P01")},1:{budget:f.get("B01")}},declarations:{0:{question:portfolio,scope:"portfolio"},1:{question:budget,scope:"budget"}}},ok,[V("portfolio-value","31500"),V("budget-expenses","18000.75")],null,["0:portfolio","1:budget"]),
  t(net,null,"clarify",[],null,[])
 ]}
 ];
}
