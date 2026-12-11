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
  // Exercise the real preview/confirmation producer and its persisted SQL.
  const mapped = (currency, rows, patch={}) => ({
    sourceFormat:"mapped",accountCurrency:currency,replaceExisting:true,
    rows:rows.map((row,i)=>({occurredAt:asOf+"T11:"+String(i).padStart(2,"0")+":00Z",sourceDate:asOf,currency,...row})),
    ...patch,
  });
  const putMapped = async body => {
    const check=await post(base,{...body,dryRun:true});
    assert.equal(check.status,200,JSON.stringify(check.body));
    const put=await post(base,{...body,confirmationToken:check.body.result.previewToken});
    assert.equal(put.status,200,JSON.stringify(put.body));
    assert.deepEqual(put.body.result.effective,check.body.result.effective);
    return check.body.result;
  };
  const duplicateRow={externalId:"mapped-duplicate",occurredAt:asOf+"T11:00:00Z",type:"Vklad peněz",amount:100};
  const duplicateInput=mapped("CZK",[duplicateRow,duplicateRow]);
  const duplicate=await putMapped(duplicateInput);
  assert.equal(duplicate.duplicateRows,1);assert.equal(duplicate.imported,1);
  assert.equal(duplicate.derived.walletCashCzk,100);
  assert.equal(account().total_value_czk,100);assert.equal(stored().length,1);assert.equal(stored()[0].amount_czk,100);
  const duplicateStored=stored(),duplicateAccount={...account()};
  const conflict=await post(base,{...duplicateInput,rows:[duplicateInput.rows[0],{...duplicateInput.rows[0],amount:200}],dryRun:true});
  assert.equal(conflict.status,400);assert.match(conflict.body.error,/Conflicting Investown rows/);
  assert.deepEqual(stored(),duplicateStored);assert.deepEqual({...account()},duplicateAccount);

  const euro=await putMapped(mapped("EUR",[{externalId:"mapped-eur",type:"Vklad peněz",amount:100}]));
  assert.equal(euro.derived.walletCashCzk,2500);
  assert.equal(euro.effective.totalValueCzk,2500);
  assert.equal(db.prepare("SELECT cash_value FROM accounts WHERE provider='investown'").get().cash_value,100);
  assert.equal(account().total_value_czk,2500);
  assert.equal(stored()[0].amount,100);assert.equal(stored()[0].amount_czk,2500);

  const previousDate=new Date(asOf+"T12:00:00Z");previousDate.setUTCDate(previousDate.getUTCDate()-1);
  const historicalDay=previousDate.toISOString().slice(0,10);
  const historicalProfit=await putMapped(mapped("EUR",[{
    externalId:"mapped-historical-interest",type:"Výnos",amount:10,
    occurredAt:historicalDay+"T11:00:00Z",sourceDate:historicalDay,
  }]));
  assert.equal(historicalProfit.derived.investmentPnlCzk,240);
  const nativeProfitAccount=db.prepare("SELECT currency,realized_pnl,realized_pnl_czk,total_value_czk,raw_json FROM accounts WHERE provider='investown'").get();
  assert.equal(nativeProfitAccount.currency,"EUR");assert.equal(nativeProfitAccount.realized_pnl,10);
  assert.equal(nativeProfitAccount.realized_pnl_czk,240);assert.equal(nativeProfitAccount.total_value_czk,250);
  const nativeProfitRaw=JSON.parse(nativeProfitAccount.raw_json);
  assert.equal(nativeProfitRaw.nativeRealizedPnlCurrency,"EUR");
  assert.equal(nativeProfitRaw.nativeRealizedPnlFxBasis,"native-amounts-current-cross-rates");
  assert.equal(stored()[0].amount,10);assert.equal(stored()[0].amount_czk,240);

  const mixedRows=[
    {externalId:"mapped-deposit",type:"Vklad peněz",amount:100},
    {externalId:"mapped-principal",type:"Investice",amount:-30,projectName:"SYNTHETIC EURO",loanName:"SYNTHETIC"},
    {externalId:"mapped-reserve",type:"Nabídka ke koupi",amount:-10,projectName:"SYNTHETIC EURO",loanName:"SYNTHETIC"},
    {externalId:"mapped-usd",type:"Vklad peněz",amount:10,currency:"USD"},
  ];
  const mixed=await putMapped(mapped("EUR",mixedRows));
  assert.equal(mixed.derived.walletCashCzk,1700);assert.equal(mixed.derived.investedPrincipalCzk,750);
  assert.equal(mixed.derived.reservedOffersCzk,250);assert.equal(mixed.effective.totalValueCzk,2700);
  assert.deepEqual({...account()},{currency:"EUR",cash_value_czk:1700,invested_value_czk:1000,total_value_czk:2700,realized_pnl_czk:0});
  const holding=db.prepare("SELECT h.currency,h.market_value,h.market_value_czk FROM holdings h JOIN accounts a ON a.id=h.account_id WHERE a.provider='investown'").get();
  assert.deepEqual({...holding},{currency:"EUR",market_value:40,market_value_czk:1000});
  const snapshots=db.prepare("SELECT s.total_value_czk,s.cash_value_czk,s.invested_value_czk FROM snapshots s JOIN accounts a ON a.id=s.account_id WHERE a.provider='investown'").all();
  assert.equal(snapshots.length,1);assert.equal(snapshots[0].total_value_czk,2700);

  const mixedStored=stored(),mixedAccount={...account()};
  const nativeAppend={sourceFormat:"investown-native",accountCurrency:"CZK",replaceExisting:false,
    rows:[{externalId:"native-after-mapped",type:"Vklad peněz",amount:100,
      occurredAt:asOf+"T12:00:00Z",sourceDate:asOf,currency:"CZK"}]};
  for(const dryRun of [true,false]){
    const rejectedAppend=await post(base,{...nativeAppend,dryRun});
    assert.equal(rejectedAppend.status,400);assert.match(rejectedAppend.body.error,/stored non-CZK movements/);
    assert.deepEqual(stored(),mixedStored);assert.deepEqual({...account()},mixedAccount);
    assert.deepEqual(db.prepare("SELECT s.total_value_czk,s.cash_value_czk,s.invested_value_czk FROM snapshots s JOIN accounts a ON a.id=s.account_id WHERE a.provider='investown'").all(),snapshots);
    assert.deepEqual({...db.prepare("SELECT h.currency,h.market_value,h.market_value_czk FROM holdings h JOIN accounts a ON a.id=h.account_id WHERE a.provider='investown'").get()},{...holding});
  }
  const conflictingCurrency=await post(base,{...mapped("EUR",mixedRows.map(row=>row.externalId==="mapped-reserve"?{...row,currency:"USD"}:row)),dryRun:true});
  assert.equal(conflictingCurrency.status,400);assert.match(conflictingCurrency.body.error,/conflicting currencies/);
  assert.deepEqual(stored(),mixedStored);assert.deepEqual({...account()},mixedAccount);
  const overridden=await putMapped(mapped("EUR",mixedRows,{currentValue:120,walletCash:70}));
  assert.deepEqual(overridden.effective,{walletCashCzk:1750,investedValueCzk:1250,totalValueCzk:3000});
  const restoreInput={...input,replaceExisting:true};
  const restoredPreview=await post(base,{...restoreInput,dryRun:true});
  assert.equal(restoredPreview.status,200,JSON.stringify(restoredPreview.body));
  const restored=await post(base,{...restoreInput,confirmationToken:restoredPreview.body.result.previewToken});
  assert.equal(restored.status,200,JSON.stringify(restored.body));assertProjection(restored.body.result,e);
  assert.deepEqual(stored(),original);await csvCheck(base,e);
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
  return {provider:"investown",rows:13,previewReadOnly:true,invalidConfirmationRejected:true,nativeCurrencyForced:true,idempotent:true,malformedAmountsRejected:3,duplicateIdsDeduplicated:true,conflictingIdsRejected:true,mappedFxVerified:true,nativeProfitIndependentOfHistoricalFx:true,nativeMixedHistoryRejected:true,annualCsv:true,productionPages:3};
 }finally{db.close();if(browser)await browser.close();}
}
