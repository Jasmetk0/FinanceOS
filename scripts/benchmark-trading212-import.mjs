import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createRequire} from "node:module";
import {join,dirname} from "node:path";
import {writeFile} from "node:fs/promises";
import {go,stat,expectMoney,csvCheck} from "./benchmark-accounting.mjs";
export function expectedTrading212(asOf){
 return {csvRows:[asOf.slice(0,4)+";trading212;0;50;0;0;0;1000;0;0;3000;500;0;0;0;0;6;0"]};
}
async function post(base,path,body){
 const res=await fetch(base+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(240000)});
 return {status:res.status,body:await res.json()};
}
export async function checkTrading212Import(base,file,moduleDir,asOf){
 assert.ok(file.includes("financeos-bench-t212-"));
 const db=new DatabaseSync(file);let browser;
 try{
  db.exec("PRAGMA busy_timeout=5000");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM connections").get().n,0);
  const connect=await post(base,"/api/connections",{provider:"trading212",environment:"demo",apiKey:"synthetic-key",apiSecret:"synthetic-secret"});
  assert.equal(connect.status,200,JSON.stringify(connect.body));
  const sync=()=>post(base,"/api/sync",{provider:"trading212"});
  const state=key=>db.prepare("SELECT value FROM provider_sync_state WHERE provider='trading212' AND key=?").get(key)?.value;
  const stored=()=>db.prepare("SELECT external_id,kind,amount_czk,currency,flow_scope,category FROM transactions WHERE provider='trading212' ORDER BY external_id").all().map(r=>({...r}));
  // Fail each independent ledger stream at its completion checkpoint.
  // Orders may remain committed when a later dividend batch fails.
  for(const [stream,prefix] of [["orders","order:"],["dividends","dividend:"]]){
    db.exec("CREATE TRIGGER fixture_fail_trade_checkpoint BEFORE INSERT ON provider_sync_state WHEN NEW.provider='trading212' AND NEW.key='history_v3:"+stream+":complete' BEGIN SELECT RAISE(ABORT,'synthetic trade checkpoint failure'); END;");
    try{
      const rejected=await sync();
      assert.equal(rejected.status,207,JSON.stringify(rejected.body));
      assert.notEqual(state("history_v3:"+stream+":complete"),"true");
      assert.equal(state("history_v3:"+stream+":cursor"),undefined);
      assert.ok(!stored().some(r=>r.external_id.startsWith(prefix)),stream+" rows must roll back");
      if(stream==="dividends")assert.ok(stored().some(r=>r.external_id==="order:f1"),"independent order stream must remain committed");
    }finally{db.exec("DROP TRIGGER fixture_fail_trade_checkpoint");}
  }
  const failed=await sync();
  assert.equal(failed.status,207,JSON.stringify(failed.body));
  assert.match(failed.body.results[0].error,/no valid amount/);
  assert.notEqual(state("history_v3:cash:complete"),"true");
  assert.equal(state("history_v3:cash:cursor"),undefined);
  assert.ok(!stored().some(r=>r.external_id.startsWith("cash:")),"malformed final page must not commit the valid cash prefix");
  await writeFile(join(dirname(file),"fixture-phase"),"valid");
  // Fail after the prepared cash rows have been written, at the history
  // checkpoint. The order and dividend streams are intentionally separate.
  db.exec("CREATE TRIGGER fixture_fail_cash_checkpoint BEFORE INSERT ON provider_sync_state WHEN NEW.provider='trading212' AND NEW.key='history_v3:cash:complete' BEGIN SELECT RAISE(ABORT,'synthetic cash checkpoint failure'); END;");
  try{
    const failedCheckpoint=await sync();
    assert.equal(failedCheckpoint.status,207,JSON.stringify(failedCheckpoint.body));
    assert.notEqual(state("history_v3:cash:complete"),"true");
    assert.equal(state("history_v3:cash:cursor"),undefined);
    assert.ok(!stored().some(r=>r.external_id.startsWith("cash:")),"checkpoint failure must roll back cash rows");
  }finally{db.exec("DROP TRIGGER fixture_fail_cash_checkpoint");}
  const success=await sync();
  assert.equal(success.status,200,JSON.stringify(success.body));
  assert.deepEqual(success.body.results[0].detail.historyBackfill,{ordersComplete:true,dividendsComplete:true,cashComplete:true});
  assert.equal(state("history_v3:cash:complete"),"true");
  const original=stored();assert.equal(original.length,6);
  assert.deepEqual(original.map(r=>[r.external_id,r.kind,r.amount_czk]),[
   ["cash:dep1","deposit",3000],["cash:t1","transfer",-100],["cash:t2","transfer",100],["cash:w1","withdrawal",-500],["dividend:d1","dividend",50],["order:f1","buy",-1000]
  ]);
  assert.equal(original[0].flow_scope,"unclassified");
  assert.equal(original[1].flow_scope,"internal");
  assert.equal(original[2].flow_scope,"internal");
  assert.equal(original[3].flow_scope,"external");
  assert.ok(original.every(r=>r.currency==="CZK"));
  const value=db.prepare("SELECT total_value_czk,cash_value_czk,invested_value_czk FROM accounts WHERE provider='trading212'").get();
  assert.deepEqual({...value},{total_value_czk:2500,cash_value_czk:1500,invested_value_czk:1000});
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM holdings h JOIN accounts a ON a.id=h.account_id WHERE a.provider='trading212'").get().n,1);
  await csvCheck(base,expectedTrading212(asOf));
  const repeat=await sync();assert.equal(repeat.status,200,JSON.stringify(repeat.body));
  assert.deepEqual(stored(),original);
  await csvCheck(base,expectedTrading212(asOf));
  // Complete snapshots must commit account totals, metadata and holdings
  // together. Exercise failures before conversion and during the final write.
  const snapshotState=()=>Object.fromEntries(["accounts","assets","holdings","snapshots"].map(table=>[
    table,db.prepare("SELECT * FROM "+table+" ORDER BY rowid").all().map(row=>({...row}))
  ]));
  const snapshotBefore=snapshotState();
  for(const phase of ["snapshot-summary-incomplete","snapshot-fx-failure","snapshot-write-failure"]){
    await writeFile(join(dirname(file),"fixture-phase"),phase);
    if(phase==="snapshot-write-failure")db.exec("CREATE TRIGGER fixture_fail_snapshot BEFORE INSERT ON holdings BEGIN SELECT RAISE(ABORT,'synthetic snapshot failure'); END;");
    try{
      const rejected=await sync();
      assert.equal(rejected.status,207,phase+": "+JSON.stringify(rejected.body));
      assert.deepEqual(snapshotState(),snapshotBefore,phase+" must preserve the previous complete snapshot");
      assert.deepEqual(stored(),original,phase+" must not reach history writes");
    }finally{
      if(phase==="snapshot-write-failure")db.exec("DROP TRIGGER fixture_fail_snapshot");
    }
  }
  await writeFile(join(dirname(file),"fixture-phase"),"valid");
  const snapshotRetry=await sync();
  assert.equal(snapshotRetry.status,200,JSON.stringify(snapshotRetry.body));
  assert.deepEqual(snapshotState(),snapshotBefore);
  // Privacy must be tested with actual records, not only an empty database.
  const noteMarker="SYNTHETIC_PRIVATE_TRANSACTION_NOTE_847";
  const journalMarker="SYNTHETIC_PRIVATE_JOURNAL_847";
  db.prepare("UPDATE transactions SET note=? WHERE provider='trading212' AND external_id='cash:w1'").run(noteMarker);
  db.prepare("INSERT INTO investment_journal(id,title,thesis,created_at,status) VALUES(?,?,?,?,?)")
    .run("synthetic-journal-id","Synthetic journal",journalMarker,asOf+"T10:00:00Z","active");
  async function aiExport(query=""){
    const response=await fetch(base+"/api/export/ai-context"+query,{signal:AbortSignal.timeout(60000)});
    assert.equal(response.status,200);assert.match(response.headers.get("cache-control")??"",/no-store/);
    const raw=await response.text();
    assert.ok(!raw.includes(noteMarker));assert.ok(!raw.includes("synthetic-secret"));
    return {raw,data:JSON.parse(raw)};
  }
  // Temporarily add a manual income row with private free-text labels; remove
  // it before the existing portfolio and transaction assertions.
  const sourceMarker="SYNTHETIC_PRIVATE_SOURCE_847",categoryMarker="SYNTHETIC_PRIVATE_CATEGORY_847";
  const manualId="synthetic-ai-cashflow-account";
  const manualTransaction="synthetic-ai-cashflow";
  const baselineCashFlow=(await aiExport()).data.cashFlow;
  db.prepare("INSERT INTO accounts(id,provider,external_id,name,type,currency,updated_at) VALUES(?,'manual',?,'Synthetic cash-flow account','cash','CZK',?)").run(manualId,manualId,asOf+"T10:00:00Z");
  try{
    db.prepare("INSERT INTO transactions(id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,category,source_label,flow_scope) VALUES(?,'manual',?,?,'income',?,'CZK',1234,1234,?,?,'not_applicable')").run(manualTransaction,manualId,manualTransaction,asOf+"T10:00:00Z",categoryMarker,sourceMarker);
    const hidden=await aiExport();
    assert.ok(!hidden.raw.includes(sourceMarker)&&!hidden.raw.includes(categoryMarker));
    assert.deepEqual(hidden.data.cashFlow.categories,[]);
    assert.deepEqual(hidden.data.cashFlow.sources,[]);
    assert.equal(hidden.data.cashFlow.totals.incomeCzk,baselineCashFlow.totals.incomeCzk+1234);
    const selected=await aiExport("?cashFlowLabels=1");
    assert.ok(selected.data.cashFlow.categories.some(row=>row.category===categoryMarker));
    assert.ok(selected.data.cashFlow.sources.some(row=>row.source===sourceMarker));
    assert.deepEqual(selected.data.cashFlow.months,hidden.data.cashFlow.months);
    assert.deepEqual(selected.data.cashFlow.totals,hidden.data.cashFlow.totals);
    assert.deepEqual(selected.data.recentTransactions,[]);
    assert.equal(selected.data.providerCoverage,null);
    assert.ok(!(await aiExport()).raw.includes(sourceMarker));
  }finally{
    db.prepare("DELETE FROM transactions WHERE id=?").run(manualTransaction);
    db.prepare("DELETE FROM accounts WHERE id=?").run(manualId);
  }
  assert.deepEqual((await aiExport()).data.cashFlow,baselineCashFlow);
  const privateAccount=db.prepare("SELECT id,name FROM accounts WHERE provider='trading212'").get();
  const privateName="SYNTHETIC_PRIVATE_ACCOUNT_NAME_847";
  db.prepare("UPDATE accounts SET name=? WHERE id=?").run(privateName,privateAccount.id);
  try{
    const aliased=await aiExport();
    assert.ok(!aliased.raw.includes(privateName));
    const account=aliased.data.portfolio.accounts.find(row=>row.provider==="trading212");
    const perf=aliased.data.performance.accounts.find(row=>row.provider==="trading212");
    const holding=aliased.data.portfolio.holdings.find(row=>row.provider==="trading212");
    assert.match(account.id,/^account-\d+$/);
    assert.equal(account.name,account.id);
    assert.equal(perf.id,account.id);
    assert.equal(holding.accountId,account.id);
    assert.equal(holding.accountName,account.id);
    assert.match(holding.assetId,/^asset-\d+$/);
    assert.equal(aliased.data.insights.largestHolding.assetId,holding.assetId);
  }finally{db.prepare("UPDATE accounts SET name=? WHERE id=?").run(privateAccount.name,privateAccount.id);}
  const defaultAi=await aiExport();
  assert.ok(!defaultAi.raw.includes(journalMarker));
  assert.deepEqual(defaultAi.data.recentTransactions,[]);
  assert.deepEqual(defaultAi.data.investmentJournal,[]);
  assert.equal(defaultAi.data.providerCoverage,null);
  assert.equal(defaultAi.data.portfolio.summary.netWorthCzk,2500);
  const transactionsAi=await aiExport("?transactions=1");
  assert.ok(!transactionsAi.raw.includes(journalMarker));
  assert.equal(transactionsAi.data.recentTransactions.length,6);
  assert.deepEqual(transactionsAi.data.recentTransactions.map(r=>r.amountCzk).sort((a,b)=>a-b),[-1000,-500,-100,50,100,3000]);
  for(const row of transactionsAi.data.recentTransactions){
    for(const key of ["id","externalId","note","sourceLabel","accountName","raw_json"])assert.ok(!Object.hasOwn(row,key),key);
  }
  assert.equal(transactionsAi.data.providerCoverage,null);
  const journalAi=await aiExport("?journal=1");
  assert.equal(journalAi.data.investmentJournal.length,1);
  assert.equal(journalAi.data.investmentJournal[0].thesis,journalMarker);
  assert.ok(!Object.hasOwn(journalAi.data.investmentJournal[0],"id"));
  assert.deepEqual(journalAi.data.recentTransactions,[]);
  const allAi=await aiExport("?transactions=1&journal=1&providerDetails=1");
  assert.deepEqual(allAi.data.privacy.selectedSections,{transactions:true,journal:true,providerDetails:true,cashFlowLabels:false});
  assert.equal(allAi.data.recentTransactions.length,6);
  assert.equal(allAi.data.investmentJournal.length,1);
  assert.ok(allAi.data.providerCoverage.trading212Card);
  // A prior opt-in must not persist to later downloads.
  const afterAi=await aiExport();
  assert.deepEqual(afterAi.data.privacy.selectedSections,defaultAi.data.privacy.selectedSections);
  assert.ok(!afterAi.raw.includes(journalMarker));
  const {chromium}=createRequire(join(moduleDir,"package.json"))("playwright");browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:"cs-CZ"});
  await context.route("**/*",route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const page=await context.newPage(),errors=[];page.on("pageerror",error=>errors.push(error.message));
  await go(page,base,"/");await expectMoney(page,"Celkový majetek",2500);
  await go(page,base,"/performance");await expectMoney(page,"Investiční majetek",2500);
  await page.getByText("Celkový výkon je dočasně neúplný",{exact:true}).waitFor({state:"visible"});
  assert.equal(await stat(page,"Odhad zisku"),"—");assert.equal(await stat(page,"XIRR"),"—");
  await go(page,base,"/history");await page.getByText("Část historie má nedoložené údaje",{exact:true}).waitFor({state:"visible"});
  await page.locator("[data-history-review] > summary").click();
  const deposits=page.locator('[data-history-gap="deposit"] li');
  await deposits.first().waitFor({state:"visible"});
  assert.match((await deposits.first().innerText()).replace(/\s/g,""),/3000CZK/);
  await expectMoney(page,"Známé čisté vklady",-500);
  await go(page,base,"/analyst");
  for(const [label,sql] of [["Účty","SELECT COUNT(*) AS n FROM accounts WHERE total_value_czk != 0 OR provider != 'manual'"],["Investiční pozice","SELECT COUNT(*) AS n FROM holdings h JOIN assets a ON a.id=h.asset_id JOIN accounts ac ON ac.id=h.account_id"],["Uložené snímky účtů","SELECT COUNT(*) AS n FROM snapshots"]]){
    const metric=page.getByText(label,{exact:true}).locator("..");
    assert.equal((await metric.locator("p").last().innerText()).trim(),String(db.prepare(sql).get().n));
  }
  for(const name of ["transactions","journal","providerDetails","cashFlowLabels"]){
    const checkbox=page.locator('input[name="'+name+'"]');
    assert.equal(await checkbox.count(),1);
    assert.equal(await checkbox.isChecked(),false);
  }
  const download=page.waitForEvent("download");
  await page.locator('input[name="transactions"]').check();
  await page.getByRole("button",{name:"Stáhnout AI kontext",exact:true}).click();
  const fileDownload=await download;
  assert.match(fileDownload.url(),/transactions=1/);
  assert.match(fileDownload.suggestedFilename(),/^financeos-ai-context-/);
  await fileDownload.delete();
  assert.deepEqual(errors,[]);
  // Run the real export ingestion after the original API-only assertions.
  // The pending report is seeded in this disposable DB, not requested from
  // a broker. The preload supplies both report metadata and signed CSV.
  await writeFile(join(dirname(file),"fixture-phase"),"csv-reconciliation");
  const pending={reportId:847,timeFrom:asOf+"T00:00:00.000Z",timeTo:asOf+"T12:00:00.000Z",historical:false};
  const putState=db.prepare("INSERT INTO provider_sync_state(provider,key,value,updated_at) VALUES('trading212',?,?,?) ON CONFLICT(provider,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at");
  function queueReport(){
    db.prepare("DELETE FROM provider_sync_state WHERE provider='trading212' AND key='card_export_retry_after'").run();
    putState.run("card_export_pending",JSON.stringify(pending),asOf+"T12:00:00.000Z");
  }
  const richRows=()=>db.prepare("SELECT external_id,kind,amount_czk,flow_scope,raw_json FROM transactions WHERE provider='trading212' ORDER BY external_id").all().map(row=>({...row,raw:JSON.parse(row.raw_json??"{}")}));
  queueReport();
  const csvSync=await sync();assert.equal(csvSync.status,200,JSON.stringify(csvSync.body));
  assert.equal(state("card_export_pending"),undefined,"report must actually be processed");
  const rich=richRows();
  assert.equal(rich.length,8);
  const byId=id=>rich.find(row=>row.external_id===id);
  assert.equal(byId("cash:dep1").raw.financeOsCardExport.csvId,"dep1");
  assert.equal(byId("cash:w1").raw.financeOsCardExport.csvId,"w1");
  assert.equal(byId("cash:dep1").flow_scope,"external");
  assert.equal(byId("card-export:distinct-same-amount").raw.enrichmentOnly,true);
  assert.equal(byId("card-export:distinct-same-amount").flow_scope,"not_applicable");
  assert.equal(byId("card-export:csv-only").raw.enrichmentOnly,false);
  assert.equal(byId("card-export:csv-only").raw.financeOsCsvPrimary,true);
  const totals=()=>({...db.prepare("SELECT SUM(CASE WHEN kind='deposit' AND flow_scope='external' THEN amount_czk ELSE 0 END) AS deposits,SUM(CASE WHEN kind='withdrawal' AND flow_scope='external' THEN amount_czk ELSE 0 END) AS withdrawals FROM transactions WHERE provider='trading212' AND COALESCE(raw_json,'') NOT LIKE '%\"enrichmentOnly\":true%'").get()});
  assert.deepEqual(totals(),{deposits:3700,withdrawals:-500});
  queueReport();
  const csvReplay=await sync();assert.equal(csvReplay.status,200,JSON.stringify(csvReplay.body));
  assert.equal(state("card_export_pending"),undefined);
  assert.deepEqual(richRows().map(r=>[r.external_id,r.kind,r.amount_czk,r.flow_scope,r.raw.enrichmentOnly,r.raw.financeOsCardExport?.csvId]),rich.map(r=>[r.external_id,r.kind,r.amount_czk,r.flow_scope,r.raw.enrichmentOnly,r.raw.financeOsCardExport?.csvId]));
  assert.deepEqual(totals(),{deposits:3700,withdrawals:-500});
  // A malformed recognized cash movement at the end of a historical report
  // must not insert the valid prefix or advance the export coverage window.
  await writeFile(join(dirname(file),"fixture-phase"),"csv-malformed");
  const historyEnd=asOf+"T12:00:00.000Z";
  const historyStart=asOf+"T00:00:00.000Z";
  putState.run("card_export_backfill_version","v3",historyEnd);
  putState.run("card_export_backfill_end_v3",historyEnd,historyEnd);
  db.prepare("DELETE FROM provider_sync_state WHERE provider='trading212' AND key='card_export_backfill_complete_v3'").run();
  const historicalPending={...pending,historical:true,timeFrom:historyStart,timeTo:historyEnd};
  putState.run("card_export_pending",JSON.stringify(historicalPending),historyEnd);
  const lastRefresh=state("card_export_last_refresh");
  const beforeMalformed=richRows();
  const badCsv=await sync();
  assert.equal(badCsv.status,200,JSON.stringify(badCsv.body));
  assert.equal(state("card_export_last_error"),"Trading 212 CSV export has an invalid recognized cash movement.");
  assert.equal(state("card_export_backfill_end_v3"),historyEnd);
  assert.equal(state("card_export_backfill_complete_v3"),undefined);
  assert.equal(state("card_export_last_refresh"),lastRefresh);
  assert.deepEqual(JSON.parse(state("card_export_pending")),historicalPending);
  assert.deepEqual(richRows(),beforeMalformed);
  assert.deepEqual(totals(),{deposits:3700,withdrawals:-500});
  // Retry the same pending historical window after the provider fixes its
  // payload. Remove only the artificial cooldown to keep the test bounded.
  await writeFile(join(dirname(file),"fixture-phase"),"csv-reconciliation");
  db.prepare("DELETE FROM provider_sync_state WHERE provider='trading212' AND key='card_export_retry_after'").run();
  // Inject a late failure at the checkpoint write, after actual CSV rows
  // have been processed. Use a disposable SQLite trigger, never a real DB.
  db.exec("CREATE TRIGGER fixture_fail_csv_checkpoint BEFORE UPDATE ON provider_sync_state WHEN OLD.provider='trading212' AND OLD.key='card_export_backfill_end_v3' AND NEW.value<>OLD.value BEGIN SELECT RAISE(ABORT,'synthetic checkpoint failure'); END;");
  const stableLedger=()=>richRows().map(r=>[r.external_id,r.kind,r.amount_czk,r.flow_scope,r.raw.enrichmentOnly,r.raw.financeOsCardExport?.csvId]);
  const beforeInjected=stableLedger();
  try{
    const rejected=await sync();
    assert.equal(rejected.status,200,JSON.stringify(rejected.body));
    assert.equal(state("card_export_last_error"),"Trading 212 card export failed.");
    assert.equal(state("card_export_backfill_end_v3"),historyEnd);
    assert.deepEqual(JSON.parse(state("card_export_pending")),historicalPending);
    assert.equal(state("card_export_last_refresh"),lastRefresh);
    assert.deepEqual(stableLedger(),beforeInjected);
    assert.deepEqual(totals(),{deposits:3700,withdrawals:-500});
  }finally{db.exec("DROP TRIGGER fixture_fail_csv_checkpoint");}
  db.prepare("DELETE FROM provider_sync_state WHERE provider='trading212' AND key='card_export_retry_after'").run();
  const recoveredCsv=await sync();
  assert.equal(recoveredCsv.status,200,JSON.stringify(recoveredCsv.body));
  assert.equal(state("card_export_pending"),undefined);
  assert.equal(state("card_export_last_error"),undefined);
  assert.equal(state("card_export_backfill_end_v3"),historyStart);
  assert.deepEqual(totals(),{deposits:3700,withdrawals:-500});
  return {accountSummaryRejected:true,snapshotFxFailurePreserved:true,snapshotWriteRollback:true,snapshotRetry:true,apiOrderCheckpointRollback:true,apiDividendCheckpointRollback:true,apiCashCheckpointRollback:true,csvCheckpointFailureRollback:true,malformedCsvAtomicPreflight:true,historicalCsvRetry:true,csvReconciliation:true,csvReplayStable:true,externalCashTotals:{deposits:3700,withdrawals:-500},provider:"trading212",mockedDemo:true,rows:6,cashPages:2,malformedAmountRejected:true,checkpointProtected:true,idempotent:true,annualCsv:true,ambiguousDepositPartial:true,aiContextPopulatedPrivacy:true,aiContextBrowserDownload:true,aiContextPreviewCounts:true,productionPages:4};
 }finally{db.close();if(browser)await browser.close();}
}
