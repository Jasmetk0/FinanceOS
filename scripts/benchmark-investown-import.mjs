import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createRequire} from "node:module";
import {join} from "node:path";
import {go,expectMoney,csvCheck} from "./benchmark-accounting.mjs";

export function investownFixture(asOf){
 const movements=[
  ["deposit","Vklad peněz",10000,false],
  ["invest","Investice",-4000,true],
  ["invest-reversal","Investice",500,true],
  ["repayment","Splacení jistiny",1000,true],
  ["yield","Výnos",600,true],
  ["yield-reversal","Výnos",-100,true],
  ["fee","Poplatek",-50,false],
  ["fee-refund","Poplatek",10,false],
  ["reward","Odměna",100,false],
  ["withdraw","Výběr peněz",-1000,false],
  ["withdraw-reversal","Výběr peněz",200,false],
  ["offer","Nabídka ke koupi",-500,true],
  ["offer-release","Vrácení nabídky",200,true],
 ];
 return {
  // Native statements are always CZK regardless of form currency.
  sourceFormat:"investown-native",accountCurrency:"EUR",replaceExisting:false,
  rows:movements.map(([id,type,amount,project],i)=>({
   externalId:"synthetic-"+id,type,amount,currency:"EUR",sourceDate:asOf,
   occurredAt:asOf+"T10:"+String(i).padStart(2,"0")+":00Z",
   ...(project?{projectName:"SYNTHETIC PROJECT",loanName:"SYNTHETIC LOAN"}:{})
  }))
 };
}
export function expectedInvestown(asOf){
 return {capital:9200,reward:100,profit:460,total:9760,cash:6960,invested:2800,principal:2500,reserved:300,
  csvRows:[asOf.slice(0,4)+";investown;500;0;100;0;0;0;40;0;10000;800;3500;1000;500;200;13;0"]};
}
async function post(base,body){
 const response=await fetch(base+"/api/import/investown",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
 return {status:response.status,body:await response.json()};
}
function assertProjection(result,e){
 assert.equal(result.derived.walletCashCzk,e.cash);
 assert.equal(result.derived.investedPrincipalCzk,e.principal);
 assert.equal(result.derived.reservedOffersCzk,e.reserved);
 assert.equal(result.derived.receivedInterestCzk,500);
 assert.equal(result.derived.feesCzk,40);
 assert.equal(result.derived.investmentPnlCzk,e.profit);
 assert.equal(result.derived.externalRewardsCzk,e.reward);
 assert.equal(result.effective.totalValueCzk,e.total);
 assert.equal(result.reconciliation.ownerCapitalCzk,e.capital);
 assert.equal(result.reconciliation.differenceCzk,0);
 assert.equal(result.reconciliation.ok,true);
}
export async function checkInvestownImport(base,file,moduleDir,asOf){
 assert.ok(file.includes("financeos-bench-investown-"));
 const db=new DatabaseSync(file);
 let browser;
 try{
  db.exec("PRAGMA busy_timeout=5000");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE provider<>'manual'").get().n,0);
  const input=investownFixture(asOf),e=expectedInvestown(asOf);
  const stored=()=>db.prepare("SELECT id,external_id,kind,currency,amount,amount_czk,category,flow_scope,asset_id FROM transactions WHERE provider='investown' ORDER BY external_id").all();
  const account=()=>db.prepare("SELECT currency,total_value_czk,cash_value_czk,invested_value_czk,realized_pnl_czk FROM accounts WHERE provider='investown'").get();
  const preview=await post(base,{...input,dryRun:true});
  assert.equal(preview.status,200,JSON.stringify(preview.body));assertProjection(preview.body.result,e);
  assert.equal(stored().length,0);assert.equal(account(),undefined);
  const token=preview.body.result.previewToken;
  assert.match(token,/^[0-9a-f]{64}$/);
  const rejected=await post(base,{...input,confirmationToken:"invalid"});
  assert.equal(rejected.status,400);assert.equal(stored().length,0);assert.equal(account(),undefined);
  const imported=await post(base,{...input,confirmationToken:token});
  assert.equal(imported.status,200,JSON.stringify(imported.body));assertProjection(imported.body.result,e);
  const original=stored();assert.equal(original.length,13);
  assert.equal(new Set(original.map(r=>r.id)).size,13);
  assert.ok(original.every(r=>r.currency==="CZK"&&r.amount===r.amount_czk));
  assert.equal(original.find(r=>r.external_id.endsWith("synthetic-invest-reversal")).amount_czk,500);
  assert.deepEqual({...account()},{currency:"CZK",total_value_czk:e.total,cash_value_czk:e.cash,invested_value_czk:e.invested,realized_pnl_czk:e.profit});
  await csvCheck(base,e);
  const repeat=await post(base,{...input,dryRun:true});
  assert.equal(repeat.status,200,JSON.stringify(repeat.body));assert.equal(repeat.body.result.newTransactions,0);
  assert.equal(repeat.body.result.matchedTransactions,13);assert.deepEqual(stored(),original);
  const again=await post(base,{...input,confirmationToken:repeat.body.result.previewToken});
  assert.equal(again.status,200,JSON.stringify(again.body));assertProjection(again.body.result,e);
  assert.deepEqual(stored(),original);
  for(const amount of [null,"", "500"]){
   const malformed={...input,rows:input.rows.map((r,i)=>i===0?{...r,amount}:r)};
   const bad=await post(base,{...malformed,dryRun:true});
   assert.equal(bad.status,400,"Invalid native amount must not be coerced: "+String(amount));
   assert.deepEqual(stored(),original);
  }
  await csvCheck(base,e);
  const {chromium}=createRequire(join(moduleDir,"package.json"))("playwright");
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:"cs-CZ"});
  await context.route("**/*",route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const page=await context.newPage(),errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await go(page,base,"/");await expectMoney(page,"Celkový majetek",e.total);
  await go(page,base,"/performance");await expectMoney(page,"Čisté vklady",e.capital);
  await expectMoney(page,"Externí odměny",e.reward);await expectMoney(page,"Odhad zisku",e.profit);
  await go(page,base,"/history");await expectMoney(page,"Známé čisté vklady",e.capital);
  assert.deepEqual(errors,[]);
  return {provider:"investown",rows:13,previewReadOnly:true,invalidConfirmationRejected:true,nativeCurrencyForced:true,idempotent:true,malformedAmountsRejected:3,annualCsv:true,productionPages:3};
 }finally{db.close();if(browser)await browser.close();}
}
