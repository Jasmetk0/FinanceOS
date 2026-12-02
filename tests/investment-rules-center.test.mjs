import test from "node:test";
import assert from "node:assert/strict";
import {buildInvestmentRules,filterInvestmentRules} from "../lib/shared/investment-rules-center.ts";
const p=(start,amountCzk)=>({assetId:"a",label:"A",start,amountCzk,frequency:"daily"});
const snapshot={version:1,dca:[p("2026-01-01",250),p("2026-11-01",0),p("2027-01-01",260)],weights:[{assetId:"a",label:"A",maxWeightPct:40},{assetId:"missing",label:"Missing",maxWeightPct:5}],budgets:[{assetId:"a",label:"A",kind:"purchases",capCzk:100}],lookthrough:[{key:"stock|isin:US5949181045",label:"MSFT",maxWeightPct:5}],sectors:[{sector:"Information Technology",label:"Information Technology",maxWeightPct:30}]};
const holdings=[{assetId:"a",name:"A",symbol:"A",provider:"x",valueCzk:60},{assetId:"b",name:"B",symbol:"B",provider:"y",valueCzk:40}];
const budgets={positions:[{assetId:"a",symbol:"A",name:"A",provider:"x",buyCount:2,knownBuyCzk:150,unpricedBuyCount:1,marketCzk:60}],unassignedBuyCount:1};
const get=()=>buildInvestmentRules(snapshot,holdings,budgets,"2026-11-30");
test("all rule groups preserved, evidence breaches prioritized, X-Ray not falsely evaluated",()=>{
 const d=get();
 assert.deepEqual(d.counts,{dca:3,weights:2,budgets:1,lookthrough:1,sectors:1,locations:0});
 assert.equal(d.rows.length,8);assert.equal(d.breaches,2);assert.equal(d.unknown,1);assert.equal(d.requiresXray,2);
 assert.deepEqual(d.rows.slice(0,2).map(r=>r.status),["breach","breach"]);
 assert.equal(d.rows.filter(r=>r.status==="open-xray").every(r=>r.value===null),true);
 assert.equal(new Set(d.rows.map(r=>r.id)).size,8);
});
test("DCA phases distinguish current pause, historical and future",()=>{
 const rows=get().rows.filter(r=>r.group==="dca");
 assert.equal(rows.find(r=>r.limit===250).status,"superseded");
 assert.equal(rows.find(r=>r.limit===0).status,"paused");
 assert.equal(rows.find(r=>r.limit===260).status,"scheduled");
});
test("filters preserve exact rule groups, attention and case-insensitive identities",()=>{
 const d=get();
 assert.equal(filterInvestmentRules(d.rows,"all","",true).length,5);
 assert.equal(filterInvestmentRules(d.rows,"lookthrough","us5949181045",false).length,1);
 assert.equal(filterInvestmentRules(d.rows,"dca","",true).length,0);
 assert.equal(filterInvestmentRules(d.rows,"budgets","neúplná",false).length,1);
});
test("empty or older snapshots yield no synthetic rules",()=>{
 const d=buildInvestmentRules({version:1,dca:[],weights:[],budgets:[]},[],{positions:[],unassignedBuyCount:0},"2026-11-30");
 assert.equal(d.rows.length,0);assert.equal(d.requiresXray,0);
});
