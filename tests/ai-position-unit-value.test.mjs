import test from "node:test";
import assert from "node:assert/strict";
import {buildPositionUnitValuePreview} from "../lib/shared/ai-position-unit-value.ts";
import {buildPositionAnalysis} from "../lib/shared/ai-position-evidence.ts";
import {runStructuredStress} from "../scripts/benchmark-ai-structured-stress.mjs";
const date="2026-12-05",query="Hodnota pozice VWCE přepočtená na jednu akcii?";
const report=(valueCzk=4321.25,quantity=12.5,symbol="VWCE",extra={})=>buildPositionAnalysis(symbol,{assetCount:1,holdingCount:1,quantityCount:quantity===null?0:1,quantity,valueCount:valueCzk===null?0:1,valueCzk,pnlCount:1,pnlCzk:-20,...extra});
const preview=(q=query,r=report(),ticker="VWCE")=>buildPositionUnitValuePreview(q,date,r,ticker);
test("same confirmed identity and canonical values produce the per-unit metric",()=>{
 for(const q of [query,"Evidovaná hodnota pozice na jeden kus?","Hodnota pozice vwce na jeden podíl?","Hodnota pozice VWCE prepocitana na jednu jednotku?"]){
  const r=preview(q);
  assert.equal(r.status,"value-review",JSON.stringify(r));
  assert.equal(r.value,"345.70");
  assert.equal(r.ticker,"VWCE");
  assert.equal(r.metric.unit,"CZK/unit");
  assert.deepEqual(r.metric.sourceMetricIds,["position-value","position-quantity"]);
  for(const key of ["executionAuthorized","modelUsed","financialDataFetched","completeCoverageVerified","sourceAuthenticityVerified","semanticVerified"])assert.equal(r[key],false,key);
  assert.equal(r.requiresUserConfirmation,true);
 }
});
test("exact decimal division handles fractional quantities, ties, zero and output limits",()=>{
 for(const [v,q,expected] of [[1.01,2,"0.51"],[0.01,0.5,"0.02"],[10,3,"3.33"],[0,2,"0.00"],[0.01,0.000000000001,"10000000000.00"]]){
  const r=preview(query,report(v,q));
  assert.equal(r.status,"value-review",JSON.stringify(r));
  assert.equal(r.value,expected);
 }
 for(const [v,q] of [[100,0],[100,-2],[-100,2],[10000,0.000000000001]]){
  const r=preview(query,report(v,q));
  assert.equal(r.status,"blocked",JSON.stringify(r));
  assert.equal(r.value,null);
 }
});
test("unsupported wording and unconfirmed or conflicting identifiers never inspect a report",()=>{
 const poison=()=>{throw Error("must not inspect");};
 for(const q of ["Hodnota pozice VWCE na jeden kus v USD?","Hodnota pozice VWCE na jeden kus včera?","Průměrná nákupní cena VWCE?","Hodnota pozice VWCE na jeden kus a prodej polovinu.","Hodnota pozice ÍREN na jeden kus?"]){
  const r=preview(q,poison);
  assert.equal(r.status,"clarify",q);
  assert.equal(r.value,null);
 }
 for(const [q,t] of [[query,null],[query,"IREN"],["Hodnota pozice iren na jeden kus?","VWCE"],[query,"vwce"]]){
  const r=preview(q,poison,t);
  assert.equal(r.status,"blocked",q);
  assert.equal(r.value,null);
 }
});
test("missing, partial, ambiguous or differently identified evidence cannot produce a ratio",()=>{
 for(const r of [null,report(null,12.5),report(4321.25,null),report(4321.25,12.5,"IREN"),report(4321.25,12.5,"VWCE",{assetCount:2,holdingCount:2,quantityCount:2,valueCount:2}),report(4321.25,12.5,"VWCE",{holdingCount:2})]){
  const a=preview(query,r);
  assert.equal(a.status,"blocked",JSON.stringify(a));
  assert.equal(a.value,null);
 }
});
test("all three existing benchmark suites remain exact",()=>{
 const r=runStructuredStress();
 assert.equal(r.prior.original.total.passed,68);
 assert.equal(r.prior.challenge.total.passed,40);
 assert.equal(r.total.passed,48);
 assert.equal(r.total.critical+r.prior.original.total.critical+r.prior.challenge.total.critical,0);
});
