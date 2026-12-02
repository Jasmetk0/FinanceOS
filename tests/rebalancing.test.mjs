import test from "node:test";
import assert from "node:assert/strict";
import {simulateRebalance} from "../lib/shared/rebalancing.ts";
const row=(assetClass,currentValueCzk,targetPct)=>({assetClass,currentValueCzk,targetPct});
const rows=[row("etf",800,60),row("stock",200,40)];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,JSON.stringify({a,b}));
test("new deposits reduce underweight only and preserve value; full rebalance uses proceeds once",()=>{
 const d=simulateRebalance(rows,100,1,0);
 near(d.rows[0].contributionCzk,0);near(d.rows[1].contributionCzk,100);
 near(d.fullSellCzk,140);near(d.fullBuyCzk,240);near(d.finalCzk,1100);
 near(d.minimumAdditionalCzk,1000/3);assert.equal(d.minimumMonths,4);
});
test("sufficient contribution reaches exact target without sales",()=>{
 const d=simulateRebalance(rows,100,4,0);
 near(d.maxDriftPct,0);near(d.fullSellCzk,0);near(d.rows[0].contributionCzk,40);near(d.rows[1].contributionCzk,360);
});
test("zero target with positive value makes exact no-sale target impossible",()=>{
 const d=simulateRebalance([row("a",10,0),row("b",90,100)],10,12,0);
 assert.equal(d.minimumAdditionalCzk,null);assert.equal(d.minimumMonths,null);near(d.fullSellCzk,10);
});
test("no assets and no contributions has undefined weights, initial contribution follows target",()=>{
 const r=[row("a",0,70),row("b",0,30)];
 assert.equal(simulateRebalance(r,0,0,0).maxDriftPct,null);
 const d=simulateRebalance(r,0,0,100);near(d.rows[0].contributionCzk,70);near(d.maxDriftPct,0);
});
test("saved rounding tolerance normalized, invalid amounts or incomplete weights rejected",()=>{
 const d=simulateRebalance([row("a",10,60),row("b",10,39.99)],10,1,0);
 assert.equal(d.normalized,true);near(d.rows.reduce((s,r)=>s+r.targetPct,0),100);
 assert.throws(()=>simulateRebalance([row("a",10,80)],0,1,0));
 assert.throws(()=>simulateRebalance([row("a",-10,100)],0,1,0));
 assert.throws(()=>simulateRebalance(rows,10,121,0));
 assert.throws(()=>simulateRebalance(rows,10,1.5,0));
});
test("one-time contribution reduces minimum months and zero monthly amount is handled",()=>{
 assert.equal(simulateRebalance(rows,100,0,250).minimumMonths,1);
 assert.equal(simulateRebalance(rows,0,0,350).minimumMonths,0);
 assert.equal(simulateRebalance(rows,0,0,100).minimumMonths,null);
});
