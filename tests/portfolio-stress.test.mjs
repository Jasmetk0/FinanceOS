import test from "node:test";
import assert from "node:assert/strict";
import {stressPortfolio,STRESS_CLASSES,STRESS_PRESETS} from "../lib/shared/portfolio-stress.ts";
const holdings=(values)=>STRESS_CLASSES.map(k=>({assetClass:k,currentValueCzk:values[k]??0}));
const shocks=(values)=>Object.fromEntries(STRESS_CLASSES.map(k=>[k,values[k]??0]));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,JSON.stringify({a,b}));
test("simultaneous independent CZK shocks reconcile gross gains, losses and contribution points",()=>{
 const d=stressPortfolio(holdings({etf:600,stock:200,crypto:100,cash:100}),shocks({etf:-30,stock:10,crypto:-80}));
 near(d.initialCzk,1000);near(d.afterCzk,760);near(d.changeCzk,-240);near(d.changePct,-24);
 near(d.grossLossCzk,260);near(d.grossGainCzk,20);near(d.rows.reduce((s,r)=>s+r.contributionPp,0),-24);
 near(d.rows.reduce((s,r)=>s+r.afterPct,0),100);near(d.recoveryPct,240/760*100);
});
test("half loss requires double the remaining value; total loss cannot recover by percentage",()=>{
 const r=holdings({etf:100});
 near(stressPortfolio(r,shocks({etf:-50})).recoveryPct,100);
 const d=stressPortfolio(r,shocks({etf:-100}));
 assert.equal(d.recoveryPct,null);assert.equal(d.changePct,-100);assert.ok(d.rows.every(r=>r.afterPct===null));
});
test("empty portfolio is undefined in percent, growth needs no recovery",()=>{
 assert.equal(stressPortfolio(holdings({}),shocks({})).changePct,null);
 assert.equal(stressPortfolio(holdings({etf:100}),shocks({etf:25})).recoveryPct,0);
});
test("all built-in illustrative scenarios remain valid and neutral preserves value",()=>{
 const r=holdings({etf:100,crypto:100,cash:100});
 for(const p of STRESS_PRESETS)assert.ok(Number.isFinite(stressPortfolio(r,p.shocks).afterCzk));
 near(stressPortfolio(r,STRESS_PRESETS[0].shocks).changeCzk,0);
});
test("reject missing or duplicate classes and invalid values and shocks",()=>{
 const r=holdings({etf:100});
 assert.throws(()=>stressPortfolio(r.slice(1),shocks({})));
 assert.throws(()=>stressPortfolio([...r.slice(1),r[1]],shocks({})));
 assert.throws(()=>stressPortfolio(holdings({stock:-1}),shocks({})));
 assert.throws(()=>stressPortfolio(r,shocks({stock:-101})));
 assert.throws(()=>stressPortfolio(r,shocks({stock:NaN})));
 assert.throws(()=>stressPortfolio(r,{...shocks({}),unknown:0}));
});
