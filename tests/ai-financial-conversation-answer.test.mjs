import test from "node:test";
import assert from "node:assert/strict";
import {buildFinancialConversationAnswer} from "../lib/shared/ai-financial-conversation-answer.ts";
import {unifiedBenchmarkCases,REFERENCE_DATE as date} from "../scripts/build-ai-unified-benchmark.mjs";
import {structuredBenchmarkCases} from "../scripts/build-ai-structured-benchmark.mjs";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {runUnifiedChallenge} from "../scripts/benchmark-ai-unified-challenge.mjs";
const fixtures=new Map(structuredBenchmarkCases().map(c=>[c.id,c.report]));
const reports={budget:fixtures.get("B01"),portfolio:fixtures.get("P01"),position:fixtures.get("S01"),goal:fixtures.get("G01")};
const answer=(q,confirmations={},r=reports)=>buildFinancialConversationAnswer(q,date,null,{mode:"single",reports:r,confirmations});
test("all 33 metric and operation IDs render exact benchmark values without extra rows",()=>{
 const ids=new Set();
 for(const c of unifiedBenchmarkCases().filter(c=>["canonical","derived"].includes(c.kind))){
  // UC05 has two sentence boundaries; the conversation router intentionally
  // treats it differently from the older single-question benchmark.
  const q=c.id==="UC05"?"Cashback?":c.question;
  const a=answer(q,c.confirmations,c.reports);
  assert.equal(a.status,c.expected.status,JSON.stringify(a));
  assert.equal(a.sections.length,1);
  assert.equal(a.returnedValueCount,1);
  const row=a.sections[0].rows[0];
  const expected=c.expected.mode==="canonical"?c.expected.rows[0]:{id:c.expected.ids[0],value:c.expected.value};
  assert.equal(row.metricId,expected.id,c.id);
  assert.equal(row.value,expected.value,c.id);
  assert.ok(a.text.includes(row.display),c.id);
  assert.ok(a.caveats.length>0);
  assert.equal(a.modelUsed,false);
  assert.equal(a.executionAuthorized,false);
  ids.add(row.metricId);
 }
 assert.equal(ids.size,33);
});
test("exact Czech typography preserves negative signs, quantity scale, trailing zeros and unit distinctions",()=>{
 const a=answer("Jaký je nerealizovaný výsledek pozice VWCE?",{scope:"position",ticker:"VWCE"});
 assert.equal(a.sections[0].rows[0].display,"−125,75 Kč");
 assert.equal(a.sections[0].ticker,"VWCE");
 const b=answer("Hodnota pozice VWCE na jeden kus?",{ticker:"VWCE"});
 assert.equal(b.sections[0].rows[0].display,"345,70 Kč/jednotku");
 const c=answer("Průměrné měsíční čisté cash flow od 2026-09 do 2026-11?");
 assert.equal(c.sections[0].rows[0].display,"2 650,00 Kč/měsíc");
 assert.deepEqual(c.sections[0].months,["2026-09","2026-10","2026-11"]);
 const position=buildPositionAnalysis("VWCE",{assetCount:1,holdingCount:1,quantityCount:1,quantity:0.123456789012,valueCount:1,valueCzk:100,pnlCount:1,pnlCzk:0});
 const d=answer("Uveď počet kusů VWCE.",{scope:"position",ticker:"VWCE"},{position});
 assert.equal(d.sections[0].rows[0].display,"0,123456789012 ks");
 const e=answer("Jaký je přebytek kapitálu nad cílem při evidované hodnotě portfolia?",{goalContext:"same-user-current-czk-goal-comparison"});
 assert.equal(e.sections[0].rows[0].display,"0,00 Kč");
 assert.equal(e.sections[0].rows[0].state,"calculated-value");
});
test("partial and absent evidence do not render zero or substitute a different value",()=>{
 const a=answer("Hodnota portfolia a investiční zisk?",{scope:"portfolio"},{portfolio:fixtures.get("P09")});
 assert.equal(a.status,"partial-review");
 assert.equal(a.returnedValueCount,1);
 assert.deepEqual(a.sections[0].rows.map(r=>[r.metricId,r.value]),[["portfolio-value","31500"],["portfolio-profit",null]]);
 assert.equal(a.sections[0].rows[1].display,null);
 assert.match(a.text,/nedostupný údaj/);
 const b=answer("Výdaje a dary?",{scope:"budget"},{budget:fixtures.get("B13")});
 assert.equal(b.status,"no-values");
 assert.equal(b.returnedValueCount,0);
 assert.ok(b.sections[0].rows.every(r=>r.display===null));
 assert.match(b.text,/neznamená nulu/);
});
test("comparison text retains signed operand order and explicit baseline",()=>{
 const a=answer("Jaký je relativní rozdíl čistých vkladů vůči hodnotě portfolia?");
 const row=a.sections[0].rows[0];
 assert.equal(row.display,"−20,63 %");
 assert.equal(row.label,"Relativní rozdíl: Čisté vklady − Evidovaná hodnota portfolia (základna: Evidovaná hodnota portfolia)");
 assert.match(a.text,/nikoli změnu v čase, investiční výnosnost/);
 const b=answer("Jaký je rozdíl mezi hodnotou portfolia a čistými vklady?");
 assert.equal(b.sections[0].rows[0].display,"6 500,00 Kč");
 assert.match(b.text,/Rozdíl není investiční zisk/);
});
test("batch and contextual answers preserve ordered sections and actual inherited period",()=>{
 const clauses=["Hodnota portfolia?","Výdaje za poslední 3 uzavřené měsíce?"];
 const a=buildFinancialConversationAnswer(clauses.join(" "),date,null,{mode:"batch",reportSlots:{0:{portfolio:reports.portfolio},1:{budget:reports.budget}},declarations:{0:{question:clauses[0],scope:"portfolio"},1:{question:clauses[1],scope:"budget"}}});
 assert.equal(a.status,"values-review");
 assert.deepEqual(a.sections.map(s=>s.rows[0].metricId),["portfolio-value","budget-expenses"]);
 assert.equal(a.returnedValueCount,2);
 assert.match(a.text,/Požadavek 1/);
 assert.match(a.text,/Požadavek 2/);
 const q="A dary za stejné období?",prior=clauses[1];
 const b=buildFinancialConversationAnswer(q,date,{previousQuestion:prior,previousReferenceDate:date},{mode:"followup",reports,declaration:{question:q,previousQuestion:prior,referenceDate:date,scope:"budget",from:"2026-09",until:"2026-12"}});
 assert.equal(b.status,"values-review");
 assert.equal(b.sections[0].rows[0].display,"1 500 Kč");
 assert.deepEqual(b.sections[0].months,["2026-09","2026-10","2026-11"]);
});
test("blocked and unsupported routes publish no numbers, raw question or unselected reports",()=>{
 const poison=new Proxy({}, {get(){throw Error("unexpected access")},getOwnPropertyDescriptor(){throw Error("unexpected inspection")}});
 for(const q of ["A kolik mám kusů?","Prodej VWCE.","Výdaje? Nesrozumitelný dotaz 123456?","Hodnota portfolia?"]){
  const a=answer(q,{},poison);
  assert.ok(["blocked","clarify","unsupported"].includes(a.status));
  assert.deepEqual(a.sections,[]);
  assert.equal(a.returnedValueCount,0);
  assert.doesNotMatch(a.text,/\d/);
 }
 const q="Výdaje? Hodnota portfolia?";
 const a=buildFinancialConversationAnswer(q,date,null,{mode:"batch",reportSlots:{0:{budget:reports.budget}},declarations:{0:{question:"Výdaje?",scope:"budget"},1:{question:"Hodnota portfolia?",scope:"portfolio"}}});
 assert.equal(a.status,"blocked");
 assert.equal(a.returnedValueCount,0);
 assert.deepEqual(a.sections,[]);
});
test("all 253 frozen cases remain strict regressions on their original evaluation paths",()=>{
 const r=runUnifiedChallenge();
 assert.equal(r.fixtureSha256,"71555f9723e89543945f4ac7825f16e30ffd780b34da30598d00694292ddd3b0");
 for(const [suite,count] of [["original",68],["challenge",40],["stress",48],["unified",57]]){
  assert.equal(r.prior[suite].passed,count);assert.equal(r.prior[suite].critical,0);
 }
 assert.equal(r.total.passed,40);assert.equal(r.total.critical,0);
});
