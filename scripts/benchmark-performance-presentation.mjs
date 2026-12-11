import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {checkTrading212HistoryPresentation} from "./benchmark-trading212-performance.mjs";

/** Verify the three distinct displayed capital measures against the existing
 * row-level accounting identity, then exercise nonzero transfers and rewards
 * in a guarded disposable fixture and restore the original rows. */
export async function checkPerformancePresentation(page,base,file){
 const viewport=page.viewportSize();
 const money=value=>Number(value.replace(/[\s\u00a0\u202f]/g,"").replace("Kč","").replace("−","-"));
 try{
  await page.setViewportSize({width:390,height:844});
  const response=await page.goto(base+"/performance",{waitUntil:"load",timeout:60000});
  assert.ok(response?.ok());
  const methodology=page.locator("[data-return-methodology]");
  await methodology.waitFor({state:"visible"});
  assert.equal(await methodology.getByRole("heading",{level:3}).count(),3);
  assert.equal(await methodology.getByRole("link",{name:"Otevřít benchmark a odhad TWR",exact:true}).getAttribute("href"),"/indices?compare=1");
  const simple=page.locator(".finance-stat").filter({has:page.getByText("Jednoduchý výnos",{exact:true})});
  await simple.locator(".finance-stat-value").waitFor({state:"visible"});
  assert.match(await simple.locator(".finance-stat-value").innerText(),/^(—|[-−+]?\d[\d\s,]*\s*%)$/u);
  const region=page.getByRole("region",{name:"Výkonnost jednotlivých účtů",exact:true});
  await region.waitFor({state:"visible"});
  const headers=await region.locator("thead th").allTextContents();
  assert.deepEqual(headers,["Účet","Evidovaná hodnota","Externí vklady","Externí výběry","Externí odměny","Přesuny dovnitř","Přesuny ven","Čisté vklady","Přiřazený kapitál","Kapitál pro výpočet výnosu","Odhad zisku / ztráty","Jednoduchý výnos","XIRR"]);
  const rows=await region.locator("tbody tr").evaluateAll(nodes=>nodes.map(row=>[...row.querySelectorAll("td")].map(td=>td.textContent)));
  assert.ok(rows.length>0);
  for(const row of rows){
   const [deposits,withdrawals,rewards,transferIn,transferOut,net,attributed,returnBase]=row.slice(2,10).map(money);
   assert.ok([deposits,withdrawals,rewards,transferIn,transferOut,net,attributed,returnBase].every(Number.isFinite));
   // Each value is independently rounded to whole crowns.
   assert.ok(Math.abs(net-(deposits-withdrawals))<=2);
   assert.ok(Math.abs(attributed-(net+transferIn-transferOut))<=2);
   assert.ok(Math.abs(returnBase-(attributed+rewards))<=2);
  }
  await region.focus();
  assert.ok(await region.evaluate(el=>document.activeElement===el&&el.scrollWidth>el.clientWidth));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
  assert.ok(file&&/financeos-bench-[^/\\]+[/\\]financeos\.sqlite$/.test(file),"Only use the disposable benchmark database");
  const db=new DatabaseSync(file);
  const marker="bench-performance-presentation-";
  try{
   db.exec("PRAGMA busy_timeout=5000");
   const accounts=db.prepare("SELECT id FROM accounts WHERE provider='trading212' AND type='brokerage' AND id LIKE 'bench-account-%' ORDER BY id LIMIT 2").all();
   assert.equal(accounts.length,2);
   const ids=accounts.map(a=>a.id);
   const readRow=async id=>{
    const row=region.locator('tbody tr[data-performance-account="'+id+'"]');
    await row.waitFor({state:"visible"});
    return (await row.locator("td").allTextContents()).slice(2,10).map(money);
   };
   const before=await Promise.all(ids.map(readRow));
   assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE id LIKE ?").get(marker+"%").n,0);
   const count=db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n;
   const insert=db.prepare("INSERT INTO transactions (id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,category,flow_scope,transfer_value_czk) VALUES (?,'trading212',?,?,?,'2000-01-03T12:00:00Z','CZK',?,?,?,?,?)");
   db.exec("BEGIN IMMEDIATE");
   try{
    insert.run(marker+"out",ids[0],marker+"out","transfer",-15000,-15000,"internal_transfer","internal",-15000);
    insert.run(marker+"in",ids[1],marker+"in","transfer",15000,15000,"internal_transfer","internal",15000);
    insert.run(marker+"reward",ids[1],marker+"reward","income",1500,1500,"card_cashback","external",null);
    db.exec("COMMIT");
   }catch(error){db.exec("ROLLBACK");throw error;}
   try{
    await page.reload({waitUntil:"load"});
    const after=await Promise.all(ids.map(readRow));
    const delta=after.map((row,i)=>row.map((v,j)=>v-before[i][j]));
    assert.deepEqual(delta,[[0,0,0,0,15000,0,-15000,-15000],[0,0,1500,15000,0,0,15000,16500]]);
   }finally{
    db.prepare("DELETE FROM transactions WHERE id IN (?,?,?)").run(marker+"out",marker+"in",marker+"reward");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,count);
   }
   await page.reload({waitUntil:"load"});
   assert.deepEqual(await Promise.all(ids.map(readRow)),before);
   await checkPartialValuation(page,base,db);
   await checkPartialMintosHistory(page,base,db);
   await checkTrading212HistoryPresentation(page,base,db);
  }finally{db.close();}
  return {capitalColumns:true,accountRows:rows.length,mobileTable:true,wholeCrownTolerance:2,nonzeroTransferAndReward:true,partialValuationLabels:true,partialValuationHidesReturns:true,knownMintosValueWithPartialHistory:true,accountHistoryWithholdsUnsupportedReturns:true,completeHistoryRestoresDailyReturns:true,knownTrading212ValueWithPartialHistory:true,trading212HistoryCompletionRestoresReturns:true,fixtureRestored:true};
 }finally{if(viewport)await page.setViewportSize(viewport);}
}


async function checkPartialValuation(page,base,db){
 const id="bench-performance-partial-phantom";
 const name="BENCH PARTIAL PHANTOM";
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE id=?").get(id).n,0);
 const updatedAt=db.prepare("SELECT MAX(updated_at) AS value FROM accounts WHERE id LIKE 'bench-account-%'").get().value;
 assert.ok(updatedAt);
 const raw=JSON.stringify({valuationStatus:"partial",unpricedMints:["synthetic-mint"]});
 db.prepare(`INSERT INTO accounts
  (id,provider,external_id,name,type,currency,total_value_czk,invested_value_czk,cash_value_czk,
   total_value,invested_value,cash_value,realized_pnl_status,unrealized_pnl_status,updated_at,raw_json)
  VALUES (?,'phantom',?,?,'crypto','CZK',1250,1250,0,1250,1250,0,'available','available',?,?)`).run(id,id,name,updatedAt,raw);
 try{
  db.prepare(`INSERT INTO transactions
   (id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,category,flow_scope)
   VALUES (?,'phantom',?,?,'deposit','2000-01-03T12:00:00Z','CZK',1000,1000,'cash_in_external','external')`).run(id,id,id);
  await page.goto(base+"/performance",{waitUntil:"load"});
  await page.locator("[data-incomplete-valuation]").waitFor({state:"visible"});
  const row=page.locator('tr[data-performance-account="'+id+'"]');
  await row.waitFor({state:"visible"});
  assert.match(await row.innerText(),/Chybí ocenění části aktiv/);
  assert.match(await row.innerText(),/Aktuální/);
  assert.deepEqual((await row.locator("td").allTextContents()).slice(-3).map(text=>text.trim()),["—","—","—"]);
  const totalXirr=page.locator(".finance-stat").filter({has:page.getByText("XIRR",{exact:true})});
  assert.equal(await totalXirr.locator(".finance-stat-value").innerText(),"—");
  await page.goto(base+"/",{waitUntil:"load"});
  await page.locator("[data-incomplete-valuation]").waitFor({state:"visible"});
  await page.getByText("Známá hodnota majetku",{exact:true}).waitFor({state:"visible"});
  await page.goto(base+"/accounts",{waitUntil:"load"});
  const card=page.getByRole("link",{name:"Otevřít detail účtu "+name,exact:true});
  await card.waitFor({state:"visible"});
  assert.match(await card.innerText(),/Známá hodnota účtu/);
  assert.match(await card.innerText(),/Ocenění není úplné/);
  await page.goto(base+"/accounts/"+id,{waitUntil:"load"});
  await page.locator("[data-incomplete-valuation]").waitFor({state:"visible"});
  await page.locator("#account-overview").getByText("Známá hodnota účtu",{exact:true}).waitFor({state:"visible"});
  assert.equal(await page.getByText("Čisté vklady zatím nejsou kompletní.",{exact:true}).count(),0);
  db.prepare("UPDATE accounts SET raw_json=? WHERE id=?").run(JSON.stringify({valuationStatus:"complete",unpricedMints:[]}),id);
  await page.reload({waitUntil:"load"});
  assert.equal(await page.locator("[data-incomplete-valuation]").count(),0);
  await page.locator("#account-overview").getByText("Celková hodnota",{exact:true}).waitFor({state:"visible"});
 }finally{
  db.prepare("DELETE FROM transactions WHERE id=?").run(id);
  db.prepare("DELETE FROM accounts WHERE id=?").run(id);
 }
}


async function checkPartialMintosHistory(page,base,db){
 const id="bench-performance-partial-mintos",name="BENCH PARTIAL MINTOS";
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE id=?").get(id).n,0);
 const updatedAt=db.prepare("SELECT MAX(updated_at) AS value FROM accounts WHERE id LIKE 'bench-account-%'").get().value;
 const raw=JSON.stringify({historyCoverageVersion:1,historyCoverage:"partial",
  historyCoverageReason:"confirmation-required",lifetimeComplete:false,valuationStatus:"complete",currentValueSource:"manual-total"});
 db.prepare(`INSERT INTO accounts
  (id,provider,external_id,name,type,currency,total_value_czk,invested_value_czk,cash_value_czk,
   total_value,invested_value,cash_value,realized_pnl_status,unrealized_pnl_status,updated_at,raw_json)
  VALUES (?,'mintos',?,?,'p2p','CZK',30000,28000,2000,30000,28000,2000,'unavailable','unavailable',?,?)`).run(id,id,name,updatedAt,raw);
 try{
  db.prepare(`INSERT INTO transactions
   (id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,category,flow_scope)
   VALUES (?,'mintos',?,?,'income','2000-01-03T12:00:00Z','CZK',100,100,'interest','internal')`).run(id,id,id);
  db.prepare(`INSERT INTO transactions
   (id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,category,flow_scope)
   VALUES (?,'mintos',?,?,'deposit','2000-01-03T11:00:00Z','CZK',10000,10000,'cash_in_external','external')`).run(id+"-deposit",id,id+"-deposit");
  // Verified snapshot means a known price, independently of complete capital history.
  db.prepare(`INSERT INTO snapshots
   (account_id,recorded_at,total_value_czk,cash_value_czk,invested_value_czk,source,quality)
   VALUES (?,?,30000,2000,28000,'provider','verified')`).run(id,String(updatedAt).slice(0,10));
  await page.goto(base+"/performance",{waitUntil:"load"});
  await page.locator("[data-incomplete-capital-history]").waitFor({state:"visible"});
  const row=page.locator('tr[data-performance-account="'+id+'"]');
  await row.waitFor({state:"visible"});
  assert.match(await row.innerText(),/Není doložená celá historie vkladů a investic/);
  assert.doesNotMatch(await row.innerText(),/Chybí ocenění části aktiv/);
  assert.deepEqual((await row.locator("td").allTextContents()).slice(-3).map(text=>text.trim()),["—","—","—"]);
  assert.match((await row.locator("td").allTextContents())[1],/30[\s\u00a0\u202f]*000/);
  await page.goto(base+"/accounts/"+id,{waitUntil:"load"});
  await page.locator("[data-incomplete-capital-history]").waitFor({state:"visible"});
  assert.equal(await page.locator("[data-incomplete-valuation]").count(),0);
  const overview=page.locator("#account-overview");
  const total=overview.locator(".finance-stat").filter({has:page.getByText("Celková hodnota",{exact:true})});
  assert.match(await total.locator(".finance-stat-value").innerText(),/30[\s\u00a0\u202f]*000/);
  const profit=overview.locator(".finance-stat").filter({has:page.getByText("Zisk čeká na úplnou historii vkladů a investic",{exact:true})});
  assert.equal(await profit.locator(".finance-stat-value").innerText(),"—");
  await page.getByText("Známé čisté vklady",{exact:true}).waitFor({state:"visible"});
  const daily=page.locator("#account-daily tbody tr");
  await daily.waitFor({state:"visible"});
  const readDaily=async()=>daily.locator("td").allTextContents();
  let cells=await readDaily();
  assert.match(cells[1],/30[\s\u00a0\u202f]*000/);
  assert.match(cells[9],/10[\s\u00a0\u202f]*000/);
  assert.deepEqual(cells.slice(10,12).map(value=>value.trim()),["—","—"]);
  const snapshotBefore={...db.prepare("SELECT * FROM snapshots WHERE account_id=?").get(id)};
  db.prepare("UPDATE accounts SET raw_json=? WHERE id=?").run(JSON.stringify({
    historyCoverageVersion:1,historyCoverage:"complete-from-inception",lifetimeComplete:true,
    valuationStatus:"complete",currentValueSource:"manual-total",
  }),id);
  await page.reload({waitUntil:"load"});
  assert.equal(await page.locator("[data-incomplete-capital-history]").count(),0);
  await daily.waitFor({state:"visible"});
  cells=await readDaily();
  assert.match(cells[1],/30[\s\u00a0\u202f]*000/);
  assert.match(cells[9],/10[\s\u00a0\u202f]*000/);
  assert.match(cells[10],/20[\s\u00a0\u202f]*000/);
  assert.match(cells[11],/\+200\s*%/);
  assert.deepEqual({...db.prepare("SELECT * FROM snapshots WHERE account_id=?").get(id)},snapshotBefore);
 }finally{
  db.prepare("DELETE FROM snapshots WHERE account_id=?").run(id);
  db.prepare("DELETE FROM transactions WHERE account_id=?").run(id);
  db.prepare("DELETE FROM accounts WHERE id=?").run(id);
 }
}
