import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createRequire} from "node:module";
import {join,dirname} from "node:path";
import {writeFile} from "node:fs/promises";
import {go,stat,expectMoney,csvCheck} from "./benchmark-accounting.mjs";
const {secret}=createRequire(import.meta.url)("./benchmark-kraken-fixture.cjs");
export function expectedKraken(asOf){
 return {total:26075,cash:14950,invested:11125,deposit:25000,tradeCost:10000,
 csvRows:[asOf.slice(0,4)+";kraken;0;0;0;0;0;10000;0;0;25000;0;0;0;0;0;3;1"]};
}
async function post(base,path,body){
 const res=await fetch(base+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(120000)});
 return {status:res.status,body:await res.json()};
}
export async function checkKrakenImport(base,file,moduleDir,asOf){
 assert.ok(file.includes("financeos-bench-kraken-"));
 const db=new DatabaseSync(file);let browser;
 try{
  db.exec("PRAGMA busy_timeout=5000");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,0);
  const connect=await post(base,"/api/connections",{provider:"kraken",apiKey:"synthetic-kraken-key",apiSecret:secret});
  assert.equal(connect.status,200,JSON.stringify(connect.body));
  const sync=()=>post(base,"/api/sync",{provider:"kraken"});
  const stored=()=>db.prepare("SELECT external_id,kind,amount,amount_czk,currency,quantity,fee,flow_scope FROM transactions WHERE provider='kraken' ORDER BY external_id").all().map(r=>({...r}));
  const legs=()=>db.prepare("SELECT ledger_id,ref_id,raw_json FROM kraken_trade_ledger ORDER BY ledger_id").all().map(r=>({...r}));
  const account=()=>db.prepare("SELECT total_value_czk,cash_value_czk,invested_value_czk,raw_json FROM accounts WHERE provider='kraken'").get();
  for(const [phase,message] of [["malformed","Incomplete Kraken history page"],["bad-amount","Kraken ledger contains an invalid amount, fee, timestamp or asset; audit not completed."],["bad-trade","Kraken returned an invalid trade; previous snapshot retained."]]){
   await writeFile(join(dirname(file),"fixture-phase"),phase);
   const bad=await sync();assert.equal(bad.status,207,JSON.stringify(bad.body));assert.equal(bad.body.results[0].error,message);
   assert.equal(db.prepare("SELECT last_error FROM connections WHERE provider='kraken'").get()?.last_error,message);
   assert.equal(account(),undefined);assert.equal(stored().length,0);assert.equal(legs().length,0);
  }
  await writeFile(join(dirname(file),"fixture-phase"),"valid");
  const good=await sync();assert.equal(good.status,200,JSON.stringify(good.body));
  const detail=good.body.results[0].detail;
  assert.equal(detail.tradeHistoryComplete,true);assert.equal(detail.ledgerHistoryComplete,true);assert.equal(detail.tradeLedgerEntriesStored,2);
  const original=stored(),originalLegs=legs(),e=expectedKraken(asOf);
  assert.deepEqual(original.map(r=>[r.external_id,r.kind,r.amount_czk]),[["ledger:D1","deposit",25000],["ledger:W1","transfer",null],["trade:T1","buy",-10000]]);
  assert.ok(Math.abs(original[1].quantity+0.0011)<1e-12);assert.equal(original[1].fee,0.0001);assert.equal(original[1].flow_scope,"unclassified");
  assert.deepEqual(originalLegs.map(r=>[r.ledger_id,r.ref_id]),[["L1","T1"],["L2","T1"]]);
  const {raw_json,...value}=account();assert.deepEqual(value,{total_value_czk:e.total,cash_value_czk:e.cash,invested_value_czk:e.invested});
  const auditMeta=JSON.parse(raw_json).financeOsKrakenV2;
  assert.equal(auditMeta.dailyHistory.status,'ready');
  assert.ok(auditMeta.lastDeepAuditAt);assert.equal(auditMeta.lastDeepAuditVersion,2);assert.equal(auditMeta.historyAudit.ledgers.pagesScanned,2);
  assert.equal(auditMeta.historyAudit.trades.providerCount,null);assert.equal(auditMeta.historyAudit.ledgers.providerCount,null);
  assert.equal(auditMeta.historyAudit.trades.receivedCount,1);assert.equal(auditMeta.historyAudit.ledgers.receivedCount,4);
  const audit=await fetch(base+"/api/reports/kraken-trade-audit?year="+asOf.slice(0,4));assert.equal(audit.status,200);
  const evidence=await audit.json();assert.equal(evidence.count,1);assert.equal(evidence.counts.matched,1);assert.equal(evidence.storedLedgerCount,2);
  await csvCheck(base,e);
  const repeat=await sync();assert.equal(repeat.status,200,JSON.stringify(repeat.body));
  assert.equal(repeat.body.results[0].detail.tradeHistoryComplete,false);assert.equal(repeat.body.results[0].detail.ledgerHistoryComplete,false);
  assert.deepEqual(stored(),original);assert.deepEqual(legs(),originalLegs);
  assert.equal(JSON.parse(account().raw_json).financeOsKrakenV2.dailyHistory.status,'ready');
  assert.equal(JSON.parse(account().raw_json).financeOsKrakenV2.lastDeepAuditAt,auditMeta.lastDeepAuditAt);
  db.prepare("UPDATE accounts SET raw_json=json_remove(raw_json,'$.financeOsKrakenV2.lastDeepAuditVersion') WHERE provider='kraken'").run();
  const upgraded=await sync();assert.equal(upgraded.status,200,JSON.stringify(upgraded.body));
  assert.equal(upgraded.body.results[0].detail.historyAuditMode,"full");
  assert.equal(upgraded.body.results[0].detail.ledgerHistoryComplete,true);
  assert.equal(JSON.parse(account().raw_json).financeOsKrakenV2.lastDeepAuditVersion,2);
  assert.deepEqual(stored(),original);assert.deepEqual(legs(),originalLegs);
  // Preserve the entire last good financial state, not just row counts.
  const snapshot = () => Object.fromEntries(["accounts","assets","holdings","transactions","kraken_trade_ledger","snapshots"]
    .map(table=>[table,db.prepare("SELECT * FROM "+table+" ORDER BY rowid").all().map(row=>({...row}))]));
  const beforeRejectedSnapshots=snapshot();
  for(const [phase,message] of [
    ["bad-balance","Kraken returned an invalid balance; previous snapshot retained."],
    ["bad-ticker","Kraken returned an invalid market price; previous snapshot retained."],
    ["missing-market","Kraken cannot value an asset without a supported market pair; previous snapshot retained."],
    ["snapshot-write-failure","Synchronizace selhala. Citlivé detaily chyby nejsou zobrazeny."],
  ]){
    await writeFile(join(dirname(file),"fixture-phase"),phase);
    if(phase==="snapshot-write-failure")db.exec("CREATE TRIGGER reject_kraken_snapshot BEFORE INSERT ON snapshots BEGIN SELECT RAISE(ABORT,'Injected snapshot failure'); END");
    try{
      const bad=await sync();assert.equal(bad.status,207,JSON.stringify(bad.body));assert.equal(bad.body.results[0].error,message);
      assert.deepEqual(snapshot(),beforeRejectedSnapshots);
    }finally{
      if(phase==="snapshot-write-failure")db.exec("DROP TRIGGER reject_kraken_snapshot");
    }
  }
  await writeFile(join(dirname(file),"fixture-phase"),"valid");
  const recovered=await sync();assert.equal(recovered.status,200,JSON.stringify(recovered.body));
  assert.deepEqual(stored(),original);assert.deepEqual(legs(),originalLegs);
  const {chromium}=createRequire(join(moduleDir,"package.json"))("playwright");browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:"cs-CZ"});
  await context.route("**/*",route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const page=await context.newPage(),errors=[];page.on("pageerror",error=>errors.push(error.message));
  await go(page,base,"/");await expectMoney(page,"Celkový majetek",e.total);
  await go(page,base,"/performance");await expectMoney(page,"Investiční majetek",e.total);
  await page.getByText("Celkový výkon je dočasně neúplný",{exact:true}).waitFor({state:"visible"});
  assert.equal(await stat(page,"Odhad zisku"),"—");
  await go(page,base,"/history");await expectMoney(page,"Známé čisté vklady",e.deposit);
  assert.deepEqual(errors,[]);
  return {provider:"kraken",mocked:true,ledgerPages:2,storedTransactions:3,tradeLegs:2,matchedTrades:1,invalidInputsRejected:6,atomicRollbackVerified:true,idempotent:true,annualCsv:true,productionPages:3};
 }finally{db.close();if(browser)await browser.close();}
}
