import test from "node:test";
import assert from "node:assert/strict";
import {reconcileIssuerRows,reconcileIssuerRowsIndependently} from "../lib/xray/issuer-reliability.ts";
const isin="IE00B5BMR087",now=Date.parse("2026-11-30T12:00:00Z");
const row=(symbol,patch={})=>({fundSymbol:"CSPX",fundIsin:isin,securitySymbol:symbol,securityIsin:null,securityName:"Synthetic "+symbol,kind:"stock",weightPct:50,asOf:"2026-11-28",source:"Synthetic official snapshot",...patch});
const old=[row("A",{asOf:"2026-11-27"}),row("B",{asOf:"2026-11-27"})];
const next=[row("A"),row("B")];
const status={isin,symbol:"CSPX",status:"ok",asOf:"2026-11-28",holdings:2};
test("coherent automatic snapshot replaces the whole previous fund",()=>{
 const result=reconcileIssuerRows(old,next,[status],now);
 assert.deepEqual(result.rows,next);
 assert.deepEqual(result.retainedIsins,[]);
 assert.equal(old[0].asOf,"2026-11-27");
});
test("mixed source, basis, invalid date and incorrect declared counts fail before replacement",()=>{
 const before=JSON.stringify(old);
 for(const [rows,fund,pattern] of [
  [[next[0],row("B",{source:"Different source"})],status,/nejednotný původ/],
  [[next[0],row("B",{exposureBasis:"reference-index"})],status,/nejednotný původ/],
  [next,{...status,holdings:3},/počet podkladů/],
  [next,{...status,holdings:2.5},/počet podkladů/],
  [next.map(r=>({...r,asOf:"2026-12-03"})),{...status,asOf:"2026-12-03"},/platné datum/],
  [next.map(r=>({...r,asOf:"2026-11-31"})),{...status,asOf:"2026-11-31"},/platné datum/],
 ]){
  assert.throws(()=>reconcileIssuerRows(old,rows,[fund],now),pattern);
  assert.equal(JSON.stringify(old),before);
 }
 assert.deepEqual(reconcileIssuerRows(old,[],[{isin,symbol:"CSPX",status:"error"}],now).rows,old);
});

test("one rejected issuer snapshot retains its own prior rows while another fund advances",()=>{
 const second="IE00B4L5Y983";
 const other=(r)=>({...r,fundIsin:second,fundSymbol:"IWDA"});
 const saved=[...old,...old.map(other)];
 const incoming=[next[0],row("B",{source:"Mixed source"}),...next.map(other)];
 const statuses=[status,{...status,isin:second,symbol:"IWDA"}];
 const result=reconcileIssuerRowsIndependently(saved,incoming,statuses,now);
 assert.deepEqual(result.rows,[...old,...next.map(other)]);
 assert.deepEqual(result.retainedIsins,[isin]);
 assert.deepEqual(result.funds.map(f=>f.status),["error","ok"]);
 assert.match(result.funds[0].error,/Neplatné/);
 assert.equal(statuses[0].status,"ok");
});
test("isolated reconciliation drops sold funds and reports rejected new funds without inventing rows",()=>{
 const second="IE00B4L5Y983";
 const result=reconcileIssuerRowsIndependently(old,[],[{...status,isin:second,symbol:"IWDA"}],now);
 assert.deepEqual(result.rows,[]);
 assert.deepEqual(result.retainedIsins,[]);
 assert.equal(result.funds[0].status,"error");
});
test("ambiguous response envelope still fails closed",()=>{
 assert.throws(()=>reconcileIssuerRowsIndependently(old,next,[status,status],now),/Duplicitní/);
 assert.throws(()=>reconcileIssuerRowsIndependently(old,[row("A",{fundIsin:"IE00B4L5Y983"})],[status],now),/jednoznačného/);
});
