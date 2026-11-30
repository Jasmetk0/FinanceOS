import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { selectInvestmentAsset, completeInvestmentPnl } from "../lib/server/investment-identity.mjs";

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE assets(id TEXT PRIMARY KEY,provider TEXT,external_id TEXT,symbol TEXT,
      name TEXT,asset_class TEXT,currency TEXT,raw_json TEXT,isin TEXT,listing_symbol TEXT);
    CREATE TABLE holdings(asset_id TEXT,market_value_czk REAL);
    INSERT INTO assets VALUES
      ('a','trading212','ABC_US_EQ','ABC','American company','stock','USD',NULL,'US0000000001','ABC'),
      ('b','trading212','ABC_DE_EQ','ABC','European company','stock','EUR',NULL,'DE0000000001','ABC'),
      ('c','kraken','ABC','ABC','Unrelated token','crypto','ABC',NULL,NULL,'ABC'),
      ('d','trading212','XYZ_DE_EQ','XYZ','Another listing','stock','EUR',NULL,'US0000000001','XYZ');
    INSERT INTO holdings VALUES ('a',50),('a',100),('b',200),('c',200),('d',1000);
  `);
  return db;
}

test("same display ticker does not select multiple instruments or a same-ISIN different symbol",t=>{
  const db=fixture(t);
  const result=selectInvestmentAsset(db,"abc","a");
  assert.equal(result.selected.id,"a");
  assert.equal(result.selected.held_value,150);
  assert.deepEqual(result.candidates.map(r=>r.id),["c","b","a"]);
});

test("legacy symbol link chooses largest holding with stable tie break",t=>{
  const db=fixture(t);
  assert.equal(selectInvestmentAsset(db," ABC ").selected.id,"c");
  db.prepare("DELETE FROM holdings WHERE asset_id = ?").run("c");
  assert.equal(selectInvestmentAsset(db,"ABC").selected.id,"b");
});

test("invalid or mismatched explicit id fails closed rather than silently selecting another asset",t=>{
  const db=fixture(t);
  for(const id of ["d","missing","","' OR 1=1 --"])
    assert.equal(selectInvestmentAsset(db,"ABC",id),null);
  assert.equal(selectInvestmentAsset(db,"unknown"),null);
  assert.equal(selectInvestmentAsset(db,"' OR 1=1 --"),null);
});

test("known P/L is summed, unknown P/L never presented as zero or complete",()=>{
  assert.equal(completeInvestmentPnl([{unrealizedPnlCzk:10},{unrealizedPnlCzk:-3}]),7);
  assert.equal(completeInvestmentPnl([{unrealizedPnlCzk:10},{unrealizedPnlCzk:null}]),null);
  assert.equal(completeInvestmentPnl([{unrealizedPnlCzk:NaN}]),null);
  assert.equal(completeInvestmentPnl([{unrealizedPnlCzk:0}]),0);
});

test("asset detail uses exact selected id for both ledger queries and chart",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const analytics=read("lib/server/analytics.ts").split("export function getAssetDetail(")[1].split("export function getHistoryData")[0];
  assert.ok(analytics.includes("selectInvestmentAsset(db, symbolInput, preferredAssetId)"));
  assert.ok(analytics.includes("WHERE h.asset_id = ?"));
  assert.ok(analytics.includes("WHERE t.asset_id = ?"));
  assert.equal(analytics.split(".all(asset.id)").length-1,2);
  assert.ok(!analytics.includes("assetIds"));
  const page=read("app/investments/[symbol]/page.tsx");
  assert.ok(page.includes("getAssetDetail(decodeURIComponent(rawSymbol), selectedAsset)"));
  assert.ok(page.includes("assetId={detail.assetId}"));
  assert.ok(page.includes("detail.alternatives.map"));
});
