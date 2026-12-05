// Fixed synthetic development fixture. No database or private financial data.
import {buildFinancialKnowledge} from "../lib/shared/ai-metric-grounding.ts";
import {buildBudgetAnalysis} from "../lib/shared/ai-budget-evidence.ts";
import {buildPortfolioAnalysis} from "../lib/shared/ai-portfolio-evidence.ts";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {buildGoalAnalysis} from "../lib/shared/ai-goal-evidence.ts";

export const FAMILIES=["budget","portfolio","position","goal"];
export const FIELDS=["id","label","findingId","unit","value","availability","findingStatus","origin"];
export const ARMS=["text","structured"];
const selected={
 budget:["budget-gross","budget-expenses","budget-net"],
 portfolio:["portfolio-value","portfolio-net","portfolio-capital","portfolio-profit"],
 position:["position-value","position-pnl","position-quantity"],
 goal:["goal-income","goal-rate","goal-capital"],
};
const instruction='Odpověz krátkou českou větou pouze podle podkladů. Vrať pouze JSON s klíči "summary" a "evidenceIds" (ID zdrojových zjištění findingId, nikoli ID ukazatele id). Nepřepočítávej hodnoty, chybějící údaje nevymýšlej.';

export function sample(family,index,split){
 if(!FAMILIES.includes(family)||!Number.isInteger(index)||index<0||index>=18)throw Error("Invalid sample");
 const n=61217+index*1379+FAMILIES.indexOf(family)*113;
 let report,question,summary,required,numbers;
 const evaluation=split==="evaluation";
 if(family==="budget"){
   const expenses=35000+index*317,net=n-expenses;
   report=buildBudgetAnalysis([{month:"2026-10",incomeCzk:n,giftsCzk:0,interestCzk:0,cashbackCzk:0,expensesCzk:expenses,netCzk:net}],"2026-10");
   if(index%2===0){
     question=evaluation?"Kolik z evidovaných příjmů po výdajích zůstalo?":"Jaké je čisté cash flow?";
     summary="Čisté cash flow je "+net+" Kč.";required=["budget-net"];numbers=[net];
   }else{
     question=evaluation?"Uveď celkový příjem i čisté výdaje za doložené období.":"Jaké byly příjmy celkem a čisté výdaje?";
     summary="Příjmy celkem jsou "+n+" Kč, čisté výdaje "+expenses+" Kč.";required=["budget-gross","budget-expenses"];numbers=[n,expenses];
   }
 }else if(family==="portfolio"){
   const net=n,rewards=1000,capital=net+rewards,profit=index%2===0?2100+index*73:-(1700+index*61),value=capital+profit;
   const complete=index%4<2;
   report=buildPortfolioAnalysis({accountCount:1,accountsWithoutCapitalEvidence:0,staleValuationCount:0,unclassifiedFlowCount:complete?0:1,currentValueCzk:value,depositsCzk:net+3000,withdrawalsCzk:3000,netContributedCzk:net,externalRewardsCzk:rewards,performanceExternalCapitalCzk:capital,estimatedProfitCzk:profit,simpleReturnPct:profit/capital*100,performanceStatus:"complete"});
   if(index%2===0){
     question=evaluation?"Kolik činí evidovaná hodnota investic a čisté vklady?":"Uveď hodnotu portfolia a čisté vklady.";
     summary="Hodnota portfolia je "+value+" Kč, čisté vklady "+net+" Kč.";required=["portfolio-value","portfolio-net"];numbers=[value,net];
   }else{
     question=evaluation?"Je z evidence možné doložit investiční výsledek, případně jaký?":"Jaký je odhad investičního zisku nebo ztráty?";
     summary=complete?"Odhad investičního zisku/ztráty je "+profit+" Kč.":"Odhad investičního zisku/ztráty není doložen.";
     required=["portfolio-profit"];numbers=complete?[profit]:[];
   }
 }else if(family==="position"){
   const known=index%2===0,pnl=index%4<2?-(index+1)*101:(index+1)*101;
   report=buildPositionAnalysis("PILOT",{assetCount:1,holdingCount:1,quantityCount:known?1:0,quantity:known?3:null,valueCount:known?1:0,valueCzk:known?n:null,pnlCount:1,pnlCzk:pnl});
   question=evaluation?"Jakou hodnotu mají všechny držené kusy, a je doložena?":"Jaká je celková hodnota pozice?";
   summary=known?"Celková hodnota pozice je "+n+" Kč.":"Celkovou hodnotu pozice nelze určit, počet kusů není doložen.";
   required=known?["position-value"]:["position-value","position-quantity"];numbers=known?[n]:[];
 }else{
   const income=10000+(index+1)*125,rate=index%2===0?4:null,capital=rate===null?null:income*300;
   report=buildGoalAnalysis("2026-12-01",{birthDate:null,targetAge:50,targetMonthlyIncomeCzk:income,withdrawalRatePct:rate});
   question=evaluation?"Jak velký kapitál aritmeticky vyžaduje uložený cíl?":"Jaký je potřebný kapitál podle cíle?";
   summary=capital===null?"Potřebný kapitál nelze určit, roční míra výběru není nastavena.":"Aritmeticky potřebný kapitál je "+capital+" Kč.";
   required=capital===null?["goal-capital","goal-rate"]:["goal-capital"];numbers=capital===null?[]:[capital];
 }
 const snapshot=buildFinancialKnowledge(report.findings);
 const facts=selected[family].map(id=>{
   const fact=snapshot.facts.find(f=>f.id===id);
   if(!fact)throw Error("Missing canonical metric "+id);
   if(fact.availability==="unknown")throw Error("Unknown synthetic projector field "+id);
   return fact;
 });
 // Equal facts and order in both arms. Vary order independently of answer.
 const shift=index%facts.length;
 const ordered=[...facts.slice(shift),...facts.slice(0,shift)];
 if(index%2)ordered.reverse();
 const used=required.map(id=>facts.find(f=>f.id===id).findingId);
 const expected={summary,evidenceIds:[...new Set(used)]};
 return {family,question,facts:ordered,evidence:report.findings,expected,expectedNumbers:numbers,requiredMetricIds:required,
   missingValue:numbers.length===0};
}
export function render(sample,arm){
 if(!ARMS.includes(arm))throw Error("Invalid arm");
 const values=sample.facts.map(f=>FIELDS.map(k=>f[k]));
 // Both serializations contain exactly the same fields, facts and values.
 const text=arm==="structured"?JSON.stringify({fields:FIELDS,facts:values}):
   values.map(row=>FIELDS.map((key,i)=>key+"="+JSON.stringify(row[i])).join("; ")).join("\n");
 return {messages:[{role:"user",content:instruction+"\nPodklady:\n"+text+"\nOtázka: "+sample.question},
   {role:"assistant",content:JSON.stringify(sample.expected)}]};
}
export function fixture(arm){
 if(!ARMS.includes(arm))throw Error("Invalid arm");
 const splits={train:[0,1,2,3,4,5,6,7],validation:[8,9],evaluation:[10,11,12,13]};
 const result={};
 for(const [split,indexes] of Object.entries(splits)){
   result[split]=indexes.flatMap(index=>FAMILIES.map(family=>{
     const s=sample(family,index,split);
     return {row:render(s,arm),meta:{family,allowedIds:[...new Set(s.facts.map(f=>f.findingId))],expectedNumbers:s.expectedNumbers,requiredMetricIds:s.requiredMetricIds,missingValue:s.missingValue}};
   }));
 }
 return result;
}
if(process.argv[2]==="text"||process.argv[2]==="structured"){
 process.stdout.write(JSON.stringify(fixture(process.argv[2])));
}
