import test from "node:test";
import assert from "node:assert/strict";
import {historyBenchmarkEvidence,assertHistoryBenchmarkParity} from "../scripts/benchmark-history-evidence.mjs";
const legacy=["Asset","Provider","Prices","Coverage","Missing CZK"];
const current=["Instrument","Platforma","Počet cen","Cenové období","Bez přepočtu do CZK","Evidence množství"];
const row=["BENCH0","trading212","90","1. 1. 2026 → 31. 3. 2026","0"];
const fixture={line:"M0,1 L2,3",axes:["1","2","3","4","5"]};
const old=(extra={})=>historyBenchmarkEvidence({...fixture,headers:legacy,rows:[row],...extra});
const next=(extra={})=>historyBenchmarkEvidence({...fixture,headers:current,rows:[[...row,"Bez známé blokující chyby; úplnost nepotvrzena"]],expectedCurrent:true,...extra});
test("additional independently checked evidence column preserves shared history parity",()=>{
 assert.doesNotThrow(()=>assertHistoryBenchmarkParity(old(),next(),"small"));
 assert.doesNotThrow(()=>assertHistoryBenchmarkParity(next(),next(),"small"));
});
test("path, axes and each common cell remain exact parity gates",()=>{
 for(const evidence of [next({line:"M0,1 L2,4"}),next({axes:["0","2","3","4","5"]}),...row.map((_,i)=>next({rows:[[...row.map((v,j)=>i===j?v+" changed":v),"Bez známé blokující chyby; úplnost nepotvrzena"]]}))])
  assert.throws(()=>assertHistoryBenchmarkParity(old(),evidence,"small"),/differs/);
});
test("reject uncertain evidence, absent new column, wrong width or unknown schemas",()=>{
 assert.throws(()=>next({rows:[[...row,"Vyřazeno: nejistá evidence"]]}),/quantity evidence/);
 assert.throws(()=>next({headers:legacy,rows:[row]}),/schema/);
 assert.throws(()=>next({rows:[row]}),/row width/);
 assert.throws(()=>old({headers:[...legacy,"Unexpected"]}),/schema/);
});
