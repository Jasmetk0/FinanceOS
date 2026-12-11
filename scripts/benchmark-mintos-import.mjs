import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createRequire} from "node:module";
import {join} from "node:path";
import {go,expectMoney,csvCheck} from "./benchmark-accounting.mjs";
export function mintosFixture(asOf){
 const movements=[
 ["d","Vklady",10000,false],
 ["i","Investice",-4000,true],
 ["ir","Investice",500,true],
 ["p","Obdržená jistina",1000,true],
 ["y","Obdržený úrok",600,true],
 ["yr","Obdržený úrok",-100,true],
 ["tax","Srážková daň",-80,false],
 ["taxr","Srážková daň",20,false],
 ["f","Mintos Core fee",-50,false],
 ["fr","Mintos Core fee",10,false],
 ["reward","Cashback bonus",100,false],
 ["w","Výběr",-800,false]
 ];
 let balance=0;
 return {sourceFormat:"mintos-native-cs",historyCoverage:"complete-from-inception",accountCurrency:"CZK",replaceExisting:true,rows:movements.map(([id,type,amount,project],i)=>({externalId:"synthetic-"+id,type,amount,balance:balance+=amount,currency:"CZK",sourceDate:asOf,occurredAt:asOf+"T10:"+String(i).padStart(2,"0")+":00Z",description:project?"ISIN: XS0000000001 (Půjčka TEST)":""}))};
}
export function expectedMintos(asOf){
 return {capital:9200,reward:100,profit:400,total:9700,cash:7200,principal:2500,csvRows:[asOf.slice(0,4)+";mintos;500;0;100;0;0;0;40;60;10000;800;0;0;0;0;12;0"]};
}
async function post(base,body){
 const res=await fetch(base+"/api/import/mintos",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
 return {status:res.status,body:await res.json()};
}
function assertProjection(r,e){
 assert.equal(r.derived.lifetimeComplete,true);assert.equal(r.derived.continuityOk,true);
 assert.equal(r.derived.openingCash,0);assert.equal(r.derived.closingCash,e.cash);
 assert.equal(r.derived.principal,e.principal);assert.equal(r.derived.grossInterest,500);
 assert.equal(r.derived.withholdingTax,60);assert.equal(r.derived.fees,40);
 assert.equal(r.derived.cashback,e.reward);assert.equal(r.derived.realizedPnl,e.profit);
 assert.equal(r.effective.totalValueCzk,e.total);assert.equal(r.effective.realizedPnlCzk,e.profit);
}
export async function checkMintosImport(base,file,moduleDir,asOf){
 assert.ok(file.includes("financeos-bench-mintos-"));
 const db=new DatabaseSync(file);let browser;
 try{
  db.exec("PRAGMA busy_timeout=5000");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE provider<>'manual'").get().n,0);
  const input=mintosFixture(asOf),e=expectedMintos(asOf);
  const stored=()=>db.prepare("SELECT id,external_id,kind,currency,amount,amount_czk,category,flow_scope,asset_id FROM transactions WHERE provider='mintos' ORDER BY external_id").all();
  const account=()=>db.prepare("SELECT currency,total_value_czk,cash_value_czk,invested_value_czk,realized_pnl_czk FROM accounts WHERE provider='mintos'").get();
  const first=await post(base,input);assert.equal(first.status,200,JSON.stringify(first.body));assertProjection(first.body.result,e);
  const original=stored();assert.equal(original.length,12);assert.equal(new Set(original.map(r=>r.id)).size,12);
  assert.ok(original.every(r=>r.currency==="CZK"&&r.amount===r.amount_czk));
  const originalAccount={...account()};
  assert.deepEqual(originalAccount,{currency:"CZK",total_value_czk:e.total,cash_value_czk:e.cash,invested_value_czk:e.principal,realized_pnl_czk:e.profit});
  await csvCheck(base,e);
  const repeat=await post(base,input);assert.equal(repeat.status,200,JSON.stringify(repeat.body));assertProjection(repeat.body.result,e);
  assert.deepEqual(stored(),original);assert.deepEqual({...account()},originalAccount);
  const badInputs=[
    ...[null,"","10000"].map(amount=>({...input,rows:input.rows.map((r,i)=>i===0?{...r,amount}:r)})),
    {...input,rows:input.rows.map((r,i)=>i===1?{...r,balance:r.balance+1}:r)},
    {...input,rows:[...input.rows,{...input.rows[0],amount:9999}]},
  ];
  for(const bad of badInputs){
   const rejected=await post(base,bad);assert.equal(rejected.status,400,JSON.stringify(rejected.body));
   assert.deepEqual(stored(),original);assert.deepEqual({...account()},originalAccount);
  }
  await csvCheck(base,e);
  const historySnapshots=()=>db.prepare("SELECT s.* FROM snapshots s JOIN accounts a ON a.id=s.account_id WHERE a.provider='mintos' ORDER BY s.id").all();
  const fullSnapshots=historySnapshots();
  const balanceOnly={accountCurrency:"CZK",rows:[],replaceExisting:true,currentValue:50,cashValue:50};
  const onlyCash=await post(base,balanceOnly);
  assert.equal(onlyCash.status,200,JSON.stringify(onlyCash.body));
  assert.equal(account().total_value_czk,50);assert.equal(account().cash_value_czk,50);
  assert.equal(account().invested_value_czk,0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM holdings h JOIN accounts a ON a.id=h.account_id WHERE a.provider='mintos'").get().n,0);
  assert.equal(db.prepare("SELECT unclassified_value_czk FROM accounts WHERE provider='mintos'").get().unclassified_value_czk,0);
  assert.deepEqual(stored(),original);assert.deepEqual(historySnapshots(),fullSnapshots);
  const unknownPositions=await post(base,{...balanceOnly,currentValue:1005,cashValue:5});
  assert.equal(unknownPositions.status,200,JSON.stringify(unknownPositions.body));
  assert.equal(db.prepare("SELECT unclassified_value_czk FROM accounts WHERE provider='mintos'").get().unclassified_value_czk,1000);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM holdings h JOIN accounts a ON a.id=h.account_id WHERE a.provider='mintos'").get().n,0);
  assert.deepEqual(stored(),original);assert.deepEqual(historySnapshots(),fullSnapshots);
  const reset=await post(base,input);assert.equal(reset.status,200,JSON.stringify(reset.body));
  const balanceState=()=>{
    const id=db.prepare("SELECT id FROM accounts WHERE provider='mintos'").get().id;
    return {
      account:db.prepare("SELECT * FROM accounts WHERE id=?").get(id),
      holdings:db.prepare("SELECT * FROM holdings WHERE account_id=? ORDER BY id").all(id),
      transactions:stored(),snapshots:historySnapshots(),
    };
  };
  const beforeBalanceFailure=balanceState();
  db.exec("CREATE TRIGGER reject_mintos_balance_clear BEFORE DELETE ON holdings WHEN OLD.account_id IN (SELECT id FROM accounts WHERE provider='mintos') BEGIN SELECT RAISE(ABORT, 'synthetic Mintos holding failure'); END");
  try{
    const rejected=await post(base,balanceOnly);
    assert.equal(rejected.status,400,JSON.stringify(rejected.body));
    assert.match(rejected.body.error,/synthetic Mintos holding failure/);
    assert.deepEqual(balanceState(),beforeBalanceFailure,"failed holdings update must restore the prior account too");
  }finally{db.exec("DROP TRIGGER reject_mintos_balance_clear");}
  const partial={
    sourceFormat:"mintos-native-cs",accountCurrency:"CZK",replaceExisting:true,
    rows:[{externalId:"partial-interest",type:"Obdržený úrok",amount:5,balance:5,
      currency:"CZK",sourceDate:asOf,occurredAt:asOf+"T12:00:00Z",description:"ISIN: XS0000000001"}],
  };
  // Zero opening cash with interest on an older investment cannot prove its
  // principal was zero. Even a mistaken declaration must not invent that proof.
  for(const candidate of [partial,{...partial,historyCoverage:"complete-from-inception"},
    {...input,historyCoverage:"partial"}]){
    const rejected=await post(base,candidate);
    assert.equal(rejected.status,400,JSON.stringify(rejected.body));
    assert.deepEqual(stored(),original);assert.deepEqual({...account()},originalAccount);
  }
  const partialResult=await post(base,{...partial,currentValue:1005});
  assert.equal(partialResult.status,200,JSON.stringify(partialResult.body));
  assert.equal(partialResult.body.result.derived.lifetimeComplete,false);
  assert.equal(partialResult.body.result.derived.historyCoverage,"partial");
  assert.equal(partialResult.body.result.effective.totalValueCzk,1005);
  const partialAccount=db.prepare("SELECT id,raw_json,realized_pnl_status,unclassified_value_czk FROM accounts WHERE provider='mintos'").get();
  const partialRaw=JSON.parse(partialAccount.raw_json);
  assert.equal(partialRaw.valuationStatus,"complete");
  assert.equal(partialRaw.currentValueSource,"manual-total");
  assert.equal(partialAccount.realized_pnl_status,"partial");
  assert.equal(partialAccount.unclassified_value_czk,1000);
  assert.equal(stored().length,1);assert.equal(stored()[0].amount,5);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM holdings WHERE account_id=?").get(partialAccount.id).n,0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM snapshots WHERE account_id=?").get(partialAccount.id).n,0);
  // A genuinely complete promotion-funded account need not begin with a deposit.
  let promotionalCash=0;
  const promotional={...input,rows:[
    ["bonus","Cashback bonus",10,""],["buy","Investice",-5,"ISIN: XS0000000002"],
    ["interest","Obdržený úrok",1,"ISIN: XS0000000002"],
  ].map(([id,type,amount,description],i)=>({externalId:"promo-"+id,type,amount,balance:promotionalCash+=amount,
    currency:"CZK",sourceDate:asOf,occurredAt:asOf+"T13:0"+i+":00Z",description}))};
  const promotion=await post(base,promotional);
  assert.equal(promotion.status,200,JSON.stringify(promotion.body));
  assert.equal(promotion.body.result.derived.lifetimeComplete,true);
  assert.equal(promotion.body.result.effective.totalValueCzk,11);
  const restored=await post(base,input);assert.equal(restored.status,200,JSON.stringify(restored.body));
  assertProjection(restored.body.result,e);assert.deepEqual(stored(),original);
  await csvCheck(base,e);
  const {chromium}=createRequire(join(moduleDir,"package.json"))("playwright");browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:"cs-CZ"});
  await context.route("**/*",route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const page=await context.newPage(),errors=[];page.on("pageerror",error=>errors.push(error.message));
  await go(page,base,"/");await expectMoney(page,"Celkový majetek",e.total);
  await go(page,base,"/performance");await expectMoney(page,"Čisté vklady",e.capital);
  await expectMoney(page,"Externí odměny",e.reward);await expectMoney(page,"Odhad zisku",e.profit);
  await go(page,base,"/history");await expectMoney(page,"Známé čisté vklady",e.capital);
  assert.deepEqual(errors,[]);
  return {provider:"mintos",rows:12,continuity:true,idempotent:true,invalidInputsRejected:badInputs.length+3,balanceOnlyUnknownPositions:true,balanceOnlyAtomicRollback:true,partialHistoryNoInventedPrincipal:true,promotionFundedFullHistory:true,annualCsv:true,productionPages:3};
 }finally{db.close();if(browser)await browser.close();}
}
