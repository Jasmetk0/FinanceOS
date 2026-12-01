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
  const failed=await sync();
  assert.equal(failed.status,207,JSON.stringify(failed.body));
  assert.match(failed.body.results[0].error,/no valid amount/);
  assert.notEqual(state("history_v3:cash:complete"),"true");
  assert.equal(state("history_v3:cash:cursor"),undefined);
  assert.ok(!stored().some(r=>r.external_id==="cash:w1"));
  await writeFile(join(dirname(file),"fixture-phase"),"valid");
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
  const {chromium}=createRequire(join(moduleDir,"package.json"))("playwright");browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:"cs-CZ"});
  await context.route("**/*",route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const page=await context.newPage(),errors=[];page.on("pageerror",error=>errors.push(error.message));
  await go(page,base,"/");await expectMoney(page,"Celkový majetek",2500);
  await go(page,base,"/performance");await expectMoney(page,"Investiční majetek",2500);
  await page.getByText("Celkový výkon je dočasně neúplný",{exact:true}).waitFor({state:"visible"});
  assert.equal(await stat(page,"Odhad zisku"),"—");assert.equal(await stat(page,"XIRR"),"—");
  await go(page,base,"/history");await page.getByText("Část historie má nedoložené údaje",{exact:true}).waitFor({state:"visible"});
  await expectMoney(page,"Známé čisté vklady",-500);
  assert.deepEqual(errors,[]);
  return {provider:"trading212",mockedDemo:true,rows:6,cashPages:2,malformedAmountRejected:true,checkpointProtected:true,idempotent:true,annualCsv:true,ambiguousDepositPartial:true,productionPages:3};
 }finally{db.close();if(browser)await browser.close();}
}
