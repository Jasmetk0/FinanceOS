import test from "node:test";
import assert from "node:assert/strict";
import {buildStructuredQuery,buildBaselineStructuredQuery} from "../lib/shared/ai-structured-query.ts";
import {financialMetricCatalog,buildFinancialKnowledge} from "../lib/shared/ai-metric-grounding.ts";
import {CHAT_ANALYSIS_QUESTIONS} from "../lib/shared/local-analysis.ts";
import {sample} from "../scripts/build-ai-knowledge-pilot.mjs";
const date="2026-12-05";
const route=id=>({summary:"intent-routing-v1",evidenceIds:[id]});
const build=(q,id)=>buildStructuredQuery(q,date,route(id));
const ids=p=>p.metricCandidates.map(m=>m.id);

test("static catalog matches canonical financial projection for all four scopes",()=>{
 let count=0;
 for(const topic of ["budget","portfolio","position","goal"]){
   const scope=CHAT_ANALYSIS_QUESTIONS.find(q=>q.id===topic);
   const catalog=financialMetricCatalog(scope.findings);
   const facts=buildFinancialKnowledge(sample(topic,0,"train").evidence).facts;
   assert.deepEqual(catalog,facts.map(({id,label,findingId,unit})=>({id,label,findingId,unit})));
   count+=catalog.length;
 }
 assert.equal(count,22);
 for(const q of CHAT_ANALYSIS_QUESTIONS.filter(q=>!["budget","portfolio","position","goal"].includes(q.id))){
   assert.deepEqual(financialMetricCatalog(q.findings),[]);
 }
});
test("compose multiple metrics, explicit calendar range and requested units without reading data",()=>{
 const p=build("Celkové příjmy a výdaje za říjen 2026 v Kč?","budget");
 assert.deepEqual(ids(p),["budget-gross","budget-expenses"]);
 assert.deepEqual(p.parameters.period.range,{from:"2026-10",until:"2026-11"});
 assert.deepEqual(p.parameters.units.requested,["CZK"]);
 assert.deepEqual(p.blockers,["period-unverified"]);
 assert.equal(p.status,"review");
 assert.equal(p.financialDataRead,false);
 assert.equal(p.executionAuthorized,false);
 assert.equal(p.requiresUserConfirmation,true);
 assert.equal(p.semanticVerified,false);
 assert.ok(p.metricCandidates.every(m=>!Object.hasOwn(m,"value")));
});
test("negation constrains metric selection but cannot override router abstention",()=>{
 const q="Ne výnosnost v procentech, jen investiční zisk.";
 const p=build(q,"portfolio");
 assert.deepEqual(ids(p),["portfolio-profit"]);
 assert.deepEqual(p.constraint.excluded,["portfolio-rate"]);
 assert.equal(p.status,"clarify"); // unit negation is unresolved independently
 assert.ok(p.blockers.includes("unresolved-unit"));
 for(const decision of ["clarify","unsupported"]){
   const a=build(q,decision);
   assert.equal(a.status,decision);
   assert.deepEqual(a.metricCandidates,[]);
   assert.equal(a.constraint,null);
   assert.equal(a.executionAuthorized,false);
 }
});
test("unit mismatch never silently prunes candidates or converts amounts",()=>{
 const p=build("Hodnota portfolia a jednoduchá výnosnost v Kč?","portfolio");
 assert.deepEqual(ids(p),["portfolio-value","portfolio-rate"]);
 assert.ok(p.blockers.includes("unit-mismatch"));
 assert.equal(p.status,"clarify");
 const both=build("Hodnota portfolia a jednoduchá výnosnost v Kč a %?","portfolio");
 assert.deepEqual(both.blockers,[]);
 assert.equal(both.status,"review");
 assert.equal(both.executionAuthorized,false);
 assert.ok(build("Hodnota portfolia v EUR?","portfolio").blockers.includes("unresolved-unit"));
});
test("scope and manual prerequisites stay separate from untrusted question text",()=>{
 const p=build("Hodnota pozice AAPL a investiční zisk?","position");
 assert.deepEqual(ids(p),["position-value"]);
 assert.equal(p.routing.prerequisite,"ticker");
 assert.ok(p.blockers.includes("manual-prerequisite"));
 assert.ok(p.notes.includes("other-topic-hints"));
 assert.equal(Object.hasOwn(p,"ticker"),false);
 const a=build("Jaký je historický vývoj?","history");
 assert.deepEqual(a.metricCatalog,[]);
 assert.ok(a.notes.includes("metric-catalog-unavailable"));
 assert.equal(a.executionAuthorized,false);
});
test("unresolved dates, unknown metrics and invalid routing fail conservatively",()=>{
 assert.ok(build("Výdaje za poslední měsíc?","budget").blockers.includes("unresolved-period"));
 assert.ok(build("Jak se mi daří?","budget").blockers.includes("missing-metric"));
 assert.ok(build("Nechci dary, ale to jiné.","budget").blockers.includes("unresolved-constraint"));
 assert.throws(()=>build("Výdaje?","arbitrary"));
 assert.throws(()=>buildStructuredQuery("Výdaje?",date,{...route("budget"),execute:true}));
 assert.throws(()=>buildStructuredQuery("Výdaje?","2026-02-29",route("budget")));
 const baseline=buildBaselineStructuredQuery("Výdaje za říjen 2026?",date);
 assert.equal(baseline.routing.topic,"budget");
 assert.equal(baseline.executionAuthorized,false);
 assert.equal(buildBaselineStructuredQuery("🦄",date).status,"unsupported");
});

test("named share count does not constrain the currency of a second metric",()=>{
 const p=build("Hodnota pozice a počet kusů?","position");
 assert.deepEqual(ids(p),["position-value","position-quantity"]);
 assert.deepEqual(p.blockers,["manual-prerequisite"]);
 assert.ok(build("Hodnota pozice v kusech?","position").blockers.includes("unit-mismatch")||build("Hodnota pozice v ks?","position").blockers.includes("unit-mismatch"));
 assert.ok(build("Hodnota pozice a počet kusů v %?","position").blockers.includes("unit-mismatch"));
});
