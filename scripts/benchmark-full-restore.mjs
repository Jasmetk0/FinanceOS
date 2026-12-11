import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createRequire} from "node:module";
import {join} from "node:path";
import {go,expectMoney,stat} from "./benchmark-accounting.mjs";
const COLLECTIONS={
 accounts:"accounts",assets:"assets",holdings:"holdings",transactions:"transactions",snapshots:"snapshots",
 assetPrices:"asset_prices",providerSyncState:"provider_sync_state",krakenTradeLedger:"kraken_trade_ledger",
 planTargets:"plan_targets",planSettings:"plan_settings",investmentJournal:"investment_journal"
};
export function logicalRows(name,rows){
 return rows.map(row=>{
  const copy={...row};
  if(name==="snapshots"||name==="assetPrices")delete copy.id;
  return JSON.stringify(Object.fromEntries(Object.entries(copy).sort(([a],[b])=>a.localeCompare(b))));
 }).sort();
}
export function seedFullRestoreEvidence(file,asOf){
 assert.ok(file.includes("financeos-bench-mixed-backup-"));
 const db=new DatabaseSync(file);
 try{
  db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
  try{
   const stamp=asOf+"T12:00:00Z",tradeDate=asOf.slice(0,4)+"-01-01T10:00:00Z",time=Date.parse(tradeDate)/1000;
   db.prepare("INSERT INTO accounts(id,provider,external_id,name,type,currency,total_value,total_value_czk,invested_value,invested_value_czk,updated_at,raw_json) VALUES('mixed-phantom','phantom','fixture-wallet','MIXED wallet','crypto','CZK',4000,4000,4000,4000,?,?)").run(stamp,JSON.stringify({valuationStatus:"complete",unpricedMints:[]}));
   const asset=db.prepare("INSERT INTO assets(id,provider,external_id,symbol,name,asset_class,currency,canonical_key,listing_symbol,raw_json) VALUES(?,?,?,?,?,'crypto',?,?,?,?)");
   asset.run("mixed-btc","kraken","XXBT","BTC","Bitcoin","EUR","crypto:BTC","BTC","{}");
   asset.run("mixed-sol","phantom","native:SOL","SOL","Solana","USD","crypto:SOL","SOL","{}");
   db.prepare("INSERT INTO holdings(id,account_id,asset_id,quantity,current_price,currency,market_value,market_value_czk,updated_at,raw_json) VALUES('mixed-sol-holding','mixed-phantom','mixed-sol',2,100,'USD',200,4000,?,?)").run(stamp,'{"fixture":true}');
   db.prepare("UPDATE transactions SET external_id='trade:T1',asset_id='mixed-btc',quantity=0.01,price=40000,fee=2,raw_json=? WHERE id='mixed-kb'").run(JSON.stringify({type:"buy",pair:"XXBTZEUR",margin:"0",vol:"0.01",cost:"400",fee:"2",time}));
   const leg=db.prepare("INSERT INTO kraken_trade_ledger(account_id,ledger_id,ref_id,raw_json) VALUES('mixed-kraken',?,'T1',?)");
   leg.run("L1",JSON.stringify({type:"trade",refid:"T1",asset:"XXBT",amount:"0.01",fee:"0",time}));
   leg.run("L2",JSON.stringify({type:"trade",refid:"T1",asset:"ZEUR",amount:"-400",fee:"2",time}));
   db.prepare("INSERT INTO transactions(id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,asset_id,quantity,category,flow_scope,raw_json) VALUES('mixed-wallet-in','phantom','mixed-phantom','fixture:wallet-in','transfer',?,'SOL',2,NULL,'mixed-sol',2,'wallet_transfer_in_unclassified','unclassified',?)").run(tradeDate,'{"fixture":"unknown basis"}');
   db.prepare("INSERT INTO snapshots(account_id,recorded_at,total_value_czk,cash_value_czk,invested_value_czk,source,quality,raw_json) VALUES('mixed-phantom',?,4000,0,4000,'reconstructed','partial',?)").run(stamp,'{"fixture":"partial"}');
   db.prepare("INSERT INTO asset_prices(asset_id,price_date,close,currency,close_czk,source,imported_at) VALUES('mixed-sol',?,100,'USD',2000,'fixture',?)").run(asOf,stamp);
   db.prepare("INSERT INTO provider_sync_state(provider,key,value,updated_at) VALUES('trading212','history_v3:cash:cursor','/api/v0/equity/history/transactions?cursor=fixture',?)").run(stamp);
   db.prepare("INSERT INTO plan_targets(asset_class,target_pct,updated_at) VALUES('crypto',10,?) ON CONFLICT(asset_class) DO UPDATE SET target_pct=excluded.target_pct,updated_at=excluded.updated_at").run(stamp);
   db.prepare("INSERT INTO plan_settings(key,value,updated_at) VALUES('fixture_backup_setting','test-value',?)").run(stamp);
   db.prepare("INSERT INTO investment_journal(id,symbol,title,thesis,created_at,status) VALUES('fixture-journal','SOL','Fixture','Synthetic thesis',?,'active')").run(stamp);
   db.exec("COMMIT");
  }catch(error){db.exec("ROLLBACK");throw error;}
 }finally{db.close();}
}
async function request(base,path,body){
 const res=await fetch(base+path,{cache:"no-store",signal:AbortSignal.timeout(60000),...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
 return {status:res.status,text:await res.text()};
}
async function exported(base){
 const r=await request(base,"/api/export");assert.equal(r.status,200);return JSON.parse(r.text);
}
function compareCollections(before,after){
 for(const name of Object.keys(COLLECTIONS))assert.deepEqual(logicalRows(name,after[name]),logicalRows(name,before[name]),"Backup collection: "+name);
}
function checkDatabase(db,backup){
 assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
 for(const [name,table] of Object.entries(COLLECTIONS))assert.deepEqual(logicalRows(name,db.prepare("SELECT * FROM "+table).all()),logicalRows(name,backup[name]),"Database/export parity: "+name);
}
export async function captureFullBackup(base,file,asOf){
 const db=new DatabaseSync(file);
 try{
  const backup=await exported(base);
  assert.equal(backup.accounts.filter(r=>r.id.startsWith("mixed-")).length,6);
  assert.equal(backup.transactions.length,35);assert.equal(backup.krakenTradeLedger.length,2);
  assert.equal(backup.holdings.length,1);assert.equal(backup.assetPrices.length,1);
  assert.equal(backup.snapshots.find(r=>r.account_id==="mixed-phantom").quality,"partial");
  checkDatabase(db,backup);
  const csv=await request(base,"/api/export/annual-report"),audit=await request(base,"/api/reports/kraken-trade-audit?year="+asOf.slice(0,4));
  assert.equal(csv.status,200);assert.equal(audit.status,200);assert.equal(JSON.parse(audit.text).counts.matched,1);
  return {backup,csv:csv.text,audit:JSON.parse(audit.text)};
 }finally{db.close();}
}
export async function checkFullRestore(base,file,original,moduleDir,asOf){
 assert.ok(file.includes("financeos-bench-restore-target-"));
 const db=new DatabaseSync(file);let browser;
 try{
  db.exec("PRAGMA busy_timeout=5000");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE provider<>'manual'").get().n,0);
  const restore=async body=>request(base,"/api/restore",body);
  const verify=async()=>{
   const actual=await exported(base);compareCollections(original.backup,actual);checkDatabase(db,actual);
   assert.equal((await request(base,"/api/export/annual-report")).text,original.csv);
   assert.deepEqual(JSON.parse((await request(base,"/api/reports/kraken-trade-audit?year="+asOf.slice(0,4))).text),original.audit);
   assert.equal(db.prepare("SELECT COUNT(*) AS n FROM connections").get().n,0);
  };
  for(let i=0;i<2;i++){
   const r=await restore(original.backup);assert.equal(r.status,200,r.text);assert.equal(JSON.parse(r.text).result.transactions,35);
   await verify();
  }
  const invalid=[
   {...original.backup,transactions:[null]},
   {...original.backup,holdings:[{id:"bad"}]},
   {...original.backup,transactions:[...original.backup.transactions,original.backup.transactions[0]]},
   {...original.backup,accounts:original.backup.accounts.map(r=>r.id==="mixed-phantom"?{...r,total_value_czk:999999}:r),
    krakenTradeLedger:[...original.backup.krakenTradeLedger,{...original.backup.krakenTradeLedger[0],account_id:"nonexistent",ledger_id:"orphan"}]}
  ];
  for(const body of invalid){const r=await restore(body);assert.equal(r.status,400,r.text);await verify();}
  const {chromium}=createRequire(join(moduleDir,"package.json"))("playwright");browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:"cs-CZ"});
  await context.route("**/*",route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const page=await context.newPage();
  await go(page,base,"/");await expectMoney(page,"Celkový majetek",96000);
  assert.equal(await page.locator("[data-incomplete-valuation]").count(),0,"Current priced wallet and historical capital gaps remain independent");
  await go(page,base,"/performance");assert.equal(await stat(page,"Odhad zisku"),"—");
  const legacy={...original.backup.snapshots.find(r=>r.account_id==="mixed-phantom")};
  delete legacy.source;delete legacy.quality;delete legacy.raw_json;
  const r=await restore({version:1,snapshots:[legacy]});assert.equal(r.status,200,r.text);
  const row=db.prepare("SELECT source,quality,raw_json FROM snapshots WHERE account_id='mixed-phantom'").get();
  assert.deepEqual({...row},{source:"reconstructed",quality:"partial",raw_json:null});
  const reset=await restore(original.backup);assert.equal(reset.status,200,reset.text);await verify();
  return {providers:5,accounts:6,transactions:35,collections:Object.keys(COLLECTIONS).length,krakenTradeLegs:2,repeatIdempotent:true,invalidBackupsRejected:invalid.length,lateRollback:true,legacyPartial:true,annualCsv:true,tradeAudit:true};
 }finally{db.close();if(browser)await browser.close();}
}
