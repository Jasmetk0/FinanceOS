import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  trading212BackfillWindow,
  canPromoteTrading212ExportCash,
  canClaimTrading212CashRow,
  trading212BackfillComplete,
  trading212CashTraversalComplete,
  trading212HistoryTraversalComplete,
  trading212CanonicalUtc,
  trading212ExportBackfillComplete,
} from "../lib/shared/trading212-history-coverage.mjs";

function source(path) {
  return readFileSync(new URL("../" + path, import.meta.url), "utf8");
}

test("newest year is audited first and next window moves backwards without gaps", () => {
  const floor = "2015-01-01T00:00:00.000Z";
  const first = trading212BackfillWindow("2026-11-10T18:00:00.000Z", floor);
  assert.equal(first.timeTo, "2026-11-10T18:00:00.000Z");
  assert.ok(first.timeFrom.startsWith("2025-"));
  const second = trading212BackfillWindow(first.timeFrom, floor);
  assert.equal(second.timeTo, first.timeFrom);
  assert.ok(second.timeFrom < first.timeFrom);
  assert.ok(first.timeFrom <= "2026-07-22T00:00:00.000Z");
  assert.ok(first.timeFrom <= "2025-11-10T00:00:00.000Z" === false);
  let cursor = first.timeFrom;
  for (let i = 0; i < 30 && !trading212BackfillComplete(cursor, floor); i++) {
    const next = trading212BackfillWindow(cursor, floor);
    assert.ok(next);
    assert.equal(next.timeTo, cursor);
    cursor = next.timeFrom;
  }
  assert.equal(cursor, floor);
  assert.equal(trading212BackfillWindow(cursor, floor), null);
});

test("backfill calculations use UTC milliseconds including leap years", () => {
  const value = trading212BackfillWindow(
    "2024-03-01T00:00:00.000Z", "2024-01-01T00:00:00.000Z", 30,
  );
  assert.equal(value.timeFrom, "2024-01-31T00:00:00.000Z");
  assert.equal(value.timeTo, "2024-03-01T00:00:00.000Z");
  assert.throws(() => trading212BackfillWindow("not-a-date", "2015-01-01"), RangeError);
  assert.throws(() => trading212BackfillWindow("2026-01-01", "2015-01-01", 900), RangeError);
});

test("unpaired deposits and withdrawals are promoted only after full coarse API traversal", () => {
  const verified = { apiCashComplete: true, possibleCoarseMatch: false, flowScope: "external" };
  for (const kind of ["deposit", "withdrawal", "income"]) {
    assert.equal(canPromoteTrading212ExportCash({ ...verified, kind }), true);
    assert.equal(canPromoteTrading212ExportCash({ ...verified, kind,
      possibleCoarseMatch: true }), false);
    assert.equal(canPromoteTrading212ExportCash({ ...verified, kind,
      apiCashComplete: false }), false);
  }
  assert.equal(canPromoteTrading212ExportCash({ ...verified,
    kind: "transfer", flowScope: "internal" }), false);
  assert.equal(canPromoteTrading212ExportCash({ ...verified,
    kind: "fee", flowScope: "not_applicable" }), false);
  assert.equal(canPromoteTrading212ExportCash({ ...verified,
    kind: "deposit", flowScope: "unclassified" }), false);
});

test("history page checkpoints persist only after ingestion, not when fetching", () => {
  const sync = source("lib/server/integrations/trading212.ts");
  assert.ok(sync.includes('const HISTORY_BACKFILL_VERSION = "v3"'));
  assert.ok(sync.includes("const [orderFetch, dividendFetch, cashFetch] = await Promise.all"));
  assert.ok(sync.indexOf("saveHistoryCheckpoint(orderFetch.checkpoint)") >
    sync.indexOf("for (const item of orders)"));
  assert.ok(sync.indexOf("saveHistoryCheckpoint(dividendFetch.checkpoint)") >
    sync.indexOf("for (const dividend of dividends)"));
  assert.ok(sync.indexOf("saveHistoryCheckpoint(cashFetch.checkpoint)") >
    sync.indexOf("for (const transaction of cashTransactions)"));
  assert.ok(sync.includes("historyRequestQueue"));
  assert.ok(sync.includes("validateHistoryPath(path, endpoint)"));
  assert.ok(source("lib/shared/trading212-history-pagination.ts").includes("new Error(\"Trading 212 returned a repeated history cursor.\")"));
  assert.ok(sync.includes("recent_cursor"));
  assert.ok(sync.includes("history_v3:cash:complete"));
});

test("CSV export is requested with API key and its own lifetime audit", () => {
  const server = source("lib/server/trading212-card.ts");
  assert.ok(server.includes('const BACKFILL_END_KEY = "card_export_backfill_end_v3"'));
  assert.ok(server.includes('const BACKFILL_START = "2015-01-01T00:00:00.000Z"'));
  assert.ok(server.includes("trading212BackfillWindow("));
  assert.ok(server.includes("trading212BackfillComplete(pending.timeFrom, BACKFILL_START)"));
  assert.ok(server.includes("setState(BACKFILL_END_KEY, pending.timeFrom)"));
  assert.ok(server.includes("reconcileStoredRichExportRows();"));
  assert.ok(server.includes("hasPlausibleCoarseCounterpart("));
  assert.ok(server.includes("financeOsCsvPrimary: true"));
  assert.ok(server.includes("possibleCoarseMatch: ambiguousMatch"));
  assert.ok(server.includes('external_id LIKE \'card-export:%\''));
});

test("account diagnostic shows both coverage stages and reconstructed gaps remain partial", () => {
  const detail = source("app/accounts/[id]/page.tsx");
  const daily = source("lib/server/trading212-history.ts");
  assert.ok(detail.includes("Základní historie pohybů API"));
  assert.ok(detail.includes("trading212ExportBackfillComplete(key=>syncState[key])"));
  assert.ok(detail.includes("card_export_backfill_end_v3"));
  assert.ok(daily.includes('trading212HistoryTraversalComplete(getState,["orders","dividends","cash"])'));
  assert.ok(detail.includes('trading212HistoryTraversalComplete(key=>syncState[key],["cash"])'));
  assert.ok(detail.includes('trading212HistoryTraversalComplete(key=>syncState[key],["orders","dividends"])'));
  assert.ok(daily.includes('trading212ExportBackfillComplete(getState)'));
  assert.ok(source("lib/server/trading212-card.ts").includes("if (!trading212ExportBackfillComplete(getState))"));
  assert.ok(source("lib/server/trading212-card.ts").includes("backfillComplete: trading212ExportBackfillComplete(getState)"));
});

test("prior complete marker cannot promote CSV cash while either pagination stream is active",()=>{
  for(const complete of [null,"false","true"]){
    for(const historicalCursor of [null,"/api/v0/equity/history/transactions?cursor=old",""]){
      for(const recentCursor of [null,"/api/v0/equity/history/transactions?cursor=new",""]){
        const expected=complete==="true"&&historicalCursor===null&&recentCursor===null;
        const apiCashComplete=trading212CashTraversalComplete({complete,historicalCursor,recentCursor});
        assert.equal(apiCashComplete,expected);
        for(const kind of ["deposit","withdrawal","income"]){
          assert.equal(canPromoteTrading212ExportCash({kind,flowScope:"external",possibleCoarseMatch:false,apiCashComplete}),expected);
          assert.equal(canPromoteTrading212ExportCash({kind,flowScope:"external",possibleCoarseMatch:true,apiCashComplete}),false);
        }
      }
    }
  }
});
test("CSV reconciliation checks both persisted API cursors before promotion",()=>{
  const server=source("lib/server/trading212-card.ts");
  assert.match(server,/const apiCashComplete = trading212CashTraversalComplete\(\{\s*complete: getState\("history_v3:cash:complete"\),\s*historicalCursor: getState\("history_v3:cash:cursor"\),\s*recentCursor: getState\("history_v3:cash:recent_cursor"\),\s*\}\)/);
});

test("a coarse API movement cannot be claimed by two distinct CSV identities",()=>{
  for(const raw of [null,undefined,"","{}",{providerData:1}]){
    assert.equal(canClaimTrading212CashRow(raw,"csv-a"),true);
  }
  const claimed={financeOsCardExport:{csvId:"csv-a",reportId:10}};
  for(const raw of [claimed,JSON.stringify(claimed)]){
    assert.equal(canClaimTrading212CashRow(raw,"csv-a"),true);
    assert.equal(canClaimTrading212CashRow(raw,"csv-b"),false);
    assert.equal(canClaimTrading212CashRow(raw,""),false);
  }
  for(const raw of ["broken","null","[]",{financeOsCardExport:null},{financeOsCardExport:{csvId:null}},{financeOsCardExport:{csvId:42}}]){
    assert.equal(canClaimTrading212CashRow(raw,"csv-a"),false);
  }
});
test("exact and approximate matching both protect existing claims; native ambiguity never falls back to CZK",()=>{
  const caller=source("lib/server/trading212-card.ts");
  const server=source("lib/server/trading212-cash-match.ts");
  assert.ok(caller.includes("return findExistingTrading212CashTransaction(getDb(),accountId,id,classification,occurredAt,signedAmount,currency,amountCzk);"));
  assert.ok(server.includes("&& canClaimTrading212CashRow(exact.raw_json,id) ? exact : null;"));
  assert.ok(server.includes("if (!id.trim() || !occurredAt) return null;"));
  const native=server.indexOf("if (nativeCandidates.length) {");
  const fallback=server.indexOf("if (amountCzk === null) return null;",native);
  assert.ok(native>=0&&fallback>native);
  assert.match(server.slice(native,fallback),/return nativeMatch && canClaimTrading212CashRow\(nativeMatch.raw_json,id\) \? nativeMatch : null;/);
  assert.ok(server.includes("return czkMatch && canClaimTrading212CashRow(czkMatch.raw_json,id) ? czkMatch : null;"));
});

test("UI and reconstruction share fail-closed traversal state across orders, dividends and cash",()=>{
 const streams=["orders","dividends","cash"];
 const state=Object.fromEntries(streams.map(stream=>["history_v3:"+stream+":complete","true"]));
 const isComplete=(selected=streams,read=key=>state[key])=>trading212HistoryTraversalComplete(read,selected);
 assert.equal(isComplete(),true);
 assert.equal(isComplete(streams,key=>state[key]??null),true);
 assert.equal(isComplete([]),false);
 for(const stream of streams){
  const prefix="history_v3:"+stream+":";
  for(const cursor of ["cursor","recent_cursor"]){
   for(const value of [""," ","invalid",false,0,{},[], "/api/v0/equity/history?cursor=next"]){
    state[prefix+cursor]=value;
    assert.equal(isComplete(),false,stream+" "+cursor+" "+JSON.stringify(value));
    assert.equal(isComplete([stream]),false);
    assert.equal(isComplete(streams.filter(s=>s!==stream)),true);
    delete state[prefix+cursor];
   }
  }
  for(const value of ["","false",true,null,undefined]){
   state[prefix+"complete"]=value;
   assert.equal(isComplete(),false);
   assert.equal(isComplete([stream]),false);
  }
  state[prefix+"complete"]="true";
  assert.equal(isComplete(),true);
 }
});

test("completed CSV backfill requires exact canonical floor, version and marker",()=>{
 const floor="2015-01-01T00:00:00.000Z";
 for(const value of [null,undefined,"","0","2014-12-31T23:59:59.999Z","2015-01-01","2015-01-01T00:00:00Z","2015-01-01T01:00:00.000+01:00","2015-01-01T00:00:00.001Z","2014-02-30T00:00:00.000Z","2014-01-01T24:00:00.000Z"]){
  assert.equal(trading212BackfillComplete(value,floor),false,String(value));
 }
 assert.equal(trading212CanonicalUtc("2024-02-29T00:00:00.000Z"),true);
 assert.equal(trading212CanonicalUtc("2025-02-29T00:00:00.000Z"),false);
 assert.equal(trading212BackfillComplete(floor,floor),true);
 assert.equal(trading212BackfillComplete("",""),false);
 for(const version of [null,"v2","v3"])for(const complete of [null,"false","true"])for(const cursor of [null,"",floor,"2026-01-01T00:00:00.000Z"]){
  const values={card_export_backfill_version:version,card_export_backfill_complete_v3:complete,card_export_backfill_end_v3:cursor};
  assert.equal(trading212ExportBackfillComplete(key=>values[key]),version==="v3"&&complete==="true"&&cursor===floor);
 }
});
