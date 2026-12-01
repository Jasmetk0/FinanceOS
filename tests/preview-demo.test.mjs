import test from "node:test";
import assert from "node:assert/strict";
import {buildPreviewDemo} from "../scripts/preview-demo-fixture.mjs";

test("demo portfolio reconciles monthly cash, holdings and snapshots",()=>{
 const demo=buildPreviewDemo("2026-12-01");
 assert.deepEqual(demo,buildPreviewDemo("2026-12-01"));
 assert.equal(demo.synthetic,true);
 assert.equal(demo.transactions.length,36);
 assert.equal(demo.snapshots.length,12);
 assert.equal(demo.assetPrices.length,24);
 assert.deepEqual(demo.connections,[]);
 let cash=0;
 for(const snap of demo.snapshots){
   cash+=demo.transactions.filter(t=>t.occurred_at===snap.recorded_at).reduce((s,t)=>s+t.amount_czk,0);
   assert.equal(snap.cash_value_czk,cash);
   assert.equal(snap.total_value_czk,snap.cash_value_czk+snap.invested_value_czk);
   assert.ok(cash>=0);
 }
 const account=demo.accounts[0];
 assert.equal(account.total_value_czk,demo.snapshots.at(-1).total_value_czk);
 assert.equal(account.invested_value_czk,demo.holdings.reduce((s,h)=>s+h.market_value_czk,0));
 assert.equal(account.total_value_czk,120000+account.unrealized_pnl_czk);
 for(const holding of demo.holdings)assert.equal(holding.quantity,demo.transactions.filter(t=>t.asset_id===holding.asset_id).reduce((s,t)=>s+t.quantity,0));
 assert.throws(()=>buildPreviewDemo("2026-02-30"));
});
