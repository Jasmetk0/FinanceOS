import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";
export const CSV_COLUMNS=["year","provider","interest_czk","dividends_czk","other_income_czk","gifts_czk","sales_proceeds_czk","purchases_czk","fees_czk","withholding_tax_czk","deposits_czk","withdrawals_czk","principal_invested_czk","principal_returned_czk","offer_reserved_czk","offer_released_czk","transaction_count","missing_czk_count"];
// The oracle deliberately supports only this isolated, deterministic fixture.
// Reject other databases before making any change.
export function readAccountingOracle(db){
 const unexpected=db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE id NOT LIKE 'bench-tx-%' OR provider<>'trading212' OR currency<>'CZK' OR kind NOT IN ('deposit','withdrawal','buy','sell','dividend')").get().n;
 const accounts=db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE provider<>'manual' AND (provider<>'trading212' OR id NOT LIKE 'bench-account-%' OR type<>'brokerage')").get().n;
 assert.equal(unexpected,0,"Unexpected fixture transactions");assert.equal(accounts,0,"Unexpected fixture accounts");
 const totals=db.prepare("SELECT COALESCE(SUM(total_value_czk),0) AS value FROM accounts WHERE id LIKE 'bench-account-%'").get();
 const rows=db.prepare(`SELECT substr(occurred_at,1,4) AS year,provider,
  SUM(CASE WHEN kind='dividend' THEN COALESCE(amount_czk,0) ELSE 0 END) AS dividends,
  SUM(CASE WHEN kind='buy' THEN -COALESCE(amount_czk,0) ELSE 0 END) AS buys,
  SUM(CASE WHEN kind='sell' THEN COALESCE(amount_czk,0) ELSE 0 END) AS sells,
  SUM(CASE WHEN kind='deposit' THEN COALESCE(amount_czk,0) ELSE 0 END) AS deposits,
  SUM(CASE WHEN kind='withdrawal' THEN -COALESCE(amount_czk,0) ELSE 0 END) AS withdrawals,
  COUNT(*) AS n,SUM(CASE WHEN amount_czk IS NULL THEN 1 ELSE 0 END) AS missing
  FROM transactions GROUP BY year,provider ORDER BY year DESC,provider`).all();
 assert.ok(rows.length>0&&totals.value>0,"Empty accounting fixture");
 const csvRows=rows.map(r=>[String(r.year),r.provider,0,r.dividends,0,0,r.sells,r.buys,0,0,r.deposits,r.withdrawals,0,0,0,0,r.n,r.missing].join(";"));
 const sum=key=>rows.reduce((n,r)=>n+r[key],0);
 const net=sum("deposits")-sum("withdrawals");
 const instruments=db.prepare(`SELECT asset_id,
   SUM(CASE WHEN kind='buy' THEN -COALESCE(amount_czk,0) ELSE 0 END) AS buys,
   SUM(CASE WHEN kind='dividend' THEN COALESCE(amount_czk,0) ELSE 0 END) AS dividends
   FROM transactions WHERE asset_id IN ('bench-asset-2','bench-asset-4') GROUP BY asset_id ORDER BY asset_id`).all();
 return {value:totals.value,net,profit:totals.value-net,deposits:sum("deposits"),withdrawals:sum("withdrawals"),dividends:sum("dividends"),sells:sum("sells"),missing:sum("missing"),csvRows,instruments};
}
export function assertAnnualCsv(csv,expected){
 const lines=csv.replace(/^\uFEFF/,"").trimEnd().split(/\r?\n/);
 assert.equal(lines.shift(),CSV_COLUMNS.join(";"),"Annual CSV schema");
 assert.deepEqual(lines,expected.csvRows,"Annual CSV versus independent SQL");
}
export async function go(page,base,path){
 const response=await page.goto(base+path,{waitUntil:"load",timeout:60000});
 assert.ok(response?.ok(),"Accounting page "+path);
}
function money(text){
 assert.match(text,/^-?[\d\s\u00a0\u202f]+\s*Kč$/u,"Expected rendered currency: "+text);
 return Number(text.replace(/[\s\u00a0\u202f]/g,"").replace("Kč",""));
}
export async function stat(page,label){
 const el=page.locator(".finance-stat").filter({has:page.getByText(label,{exact:true})}).locator(".finance-stat-value").first();
 await el.waitFor({state:"visible"});return (await el.innerText()).trim();
}
export async function expectMoney(page,label,value){assert.equal(money(await stat(page,label)),value,label);}
export async function csvCheck(base,expected){
 const response=await fetch(base+"/api/export/annual-report",{cache:"no-store",signal:AbortSignal.timeout(60000)});
 assert.equal(response.status,200);assert.match(response.headers.get("content-disposition")??"",/attachment/);
 assertAnnualCsv(await response.text(),expected);
}
export async function checkAccountingParity(page,base,file,negativeScenario){
 assert.ok(file&&/financeos-bench-/.test(file),"Only use an isolated benchmark database");
 const db=new DatabaseSync(file);
 try{
  db.exec("PRAGMA busy_timeout=5000");
  const expected=readAccountingOracle(db);
  assert.equal(expected.missing,0,"Complete initial fixture required");
  await go(page,base,"/");await expectMoney(page,"Celkový majetek",expected.value);
  await go(page,base,"/performance");
  await expectMoney(page,"Investiční majetek",expected.value);
  await expectMoney(page,"Čisté vklady",expected.net);
  await expectMoney(page,"Odhad zisku",expected.profit);
  await go(page,base,"/history");
  await expectMoney(page,"Známé čisté vklady",expected.net);
  await expectMoney(page,"Běžné vklady",expected.deposits);
  await expectMoney(page,"Běžné výběry",expected.withdrawals);
  await csvCheck(base,expected);
  await go(page,base,"/reports");
  const annual=page.locator("[data-annual-report-explorer]");
  await annual.getByLabel("Rok",{exact:true}).selectOption("all");
  const selectedExport=annual.locator("[data-annual-report-filtered-export]");
  await selectedExport.waitFor({state:"visible"});
  const year=expected.csvRows[0].split(";")[0];
  await annual.getByLabel("Rok",{exact:true}).selectOption(year);
  await annual.getByLabel("Platforma",{exact:true}).selectOption("trading212");
  const href=await selectedExport.getAttribute("href");
  assert.equal(href,"/api/export/annual-report?year="+year+"&provider=trading212");
  const download=await fetch(base+href,{cache:"no-store"});
  assert.equal(download.status,200);assert.equal(download.headers.get("x-content-type-options"),"nosniff");
  assert.match(download.headers.get("content-disposition"),new RegExp("year-"+year+"-provider-trading212"));
  const scopedExpected={csvRows:expected.csvRows.filter(row=>row.startsWith(year+";trading212;"))};
  // All 14 monetary fields must match the independent SQLite CSV oracle
  // in both layouts, including the previously inaccessible categories.
  assert.equal(scopedExpected.csvRows.length,1);
  const fields=["interestCzk","dividendsCzk","incomeCzk","giftsCzk","salesCzk","purchasesCzk","feesCzk","withholdingTaxCzk","depositsCzk","withdrawalsCzk","principalInvestedCzk","principalReturnedCzk","offerReservedCzk","offerReleasedCzk"];
  const values=scopedExpected.csvRows[0].split(";").slice(2,16).map(Number);
  await annual.getByRole("button",{name:"Všechny typy pohybů",exact:true}).click();
  const reportRow=annual.locator('[data-annual-report-row="'+year+':trading212"]');
  assert.equal(await reportRow.locator("[data-annual-report-field]").count(),14);
  for(const [i,key] of fields.entries())assert.equal(money(await reportRow.locator('[data-annual-report-field="'+key+'"]').innerText()),values[i],key);
  await annual.getByRole("button",{name:"Karty",exact:true}).click();
  const reportCard=annual.locator('[data-annual-report-card="'+year+':trading212"]');
  assert.equal(await reportCard.locator("[data-annual-report-field]").count(),14);
  for(const [i,key] of fields.entries())assert.equal(money(await reportCard.locator('[data-annual-report-field="'+key+'"]').innerText()),values[i],key);
  await annual.getByRole("button",{name:/^Další typy pohybů/}).click();
  for(const [i,key] of fields.entries()){
   if(["interestCzk","dividendsCzk","salesCzk"].includes(key))continue;
   assert.equal(money(await annual.locator('[data-annual-report-detail-total="'+key+'"]').innerText()),values[i],key+" filtered total");
  }
  await annual.getByRole("button",{name:"Skrýt částky",exact:true}).click();
  for(const field of await reportCard.locator("[data-annual-report-field]").all())assert.equal(await field.innerText(),"••••••");
  for(const field of await annual.locator("[data-annual-report-detail-total]").all())assert.equal(await field.innerText(),"••••••");
  await annual.getByRole("button",{name:"Zobrazit částky",exact:true}).click();
  await annual.getByRole("button",{name:"Tabulka",exact:true}).click();
  await annual.getByRole("button",{name:"Základní sloupce",exact:true}).click();
  assert.equal(await reportRow.locator("[data-annual-report-field]").count(),7);
  const apiCsv=await download.text();
  assertAnnualCsv(apiCsv,scopedExpected);
  const [fileDownload]=await Promise.all([page.waitForEvent("download",{timeout:15000}),selectedExport.click()]);
  try{
   assert.equal(await fileDownload.failure(),null);
   assert.match(fileDownload.suggestedFilename(),new RegExp("^financeos-annual-report-year-"+year+"-provider-trading212-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.csv$"));
   const bytes=await readFile(await fileDownload.path());
   assert.deepEqual([...bytes.subarray(0,3)],[239,187,191],"UTF-8 BOM");
   assertAnnualCsv(bytes.toString("utf8"),scopedExpected);
  }finally{await fileDownload.delete();}
  const rejected=await fetch(base+"/api/export/annual-report?year=2026&year=all");
  assert.equal(rejected.status,400);
  const empty=await fetch(base+"/api/export/annual-report?provider=nonexistent");
  assert.equal(empty.status,200);assertAnnualCsv(await empty.text(),{csvRows:[]});
  await annual.getByRole("button",{name:"Skrýt částky",exact:true}).click();
  assert.equal(await selectedExport.count(),0);
  await annual.getByRole("button",{name:"Zobrazit částky",exact:true}).click();
  await annual.getByLabel("Rok",{exact:true}).selectOption("all");
  await annual.getByLabel("Platforma",{exact:true}).selectOption("all");
  for(const [label,value] of [["Dividendy",expected.dividends],["Příjmy z prodejů",expected.sells]]){
   const el=annual.locator('[data-annual-report-total="'+label+'"]');
   await page.waitForFunction(({label,value})=>{const el=document.querySelector('[data-annual-report-total="'+label+'"]');return el&&Number(el.textContent.replace(/[^0-9-]/g,""))===value;},{label,value});
   assert.equal(money((await el.innerText()).trim()),value);
  }
  assert.equal(expected.instruments.length,2);
  assert.ok(expected.instruments.some(x=>x.buys>0)&&expected.instruments.some(x=>x.dividends>0));
  for(const asset of expected.instruments){
    await go(page,base,"/investments/BENCH"+asset.asset_id.split("-").pop()+"?asset="+asset.asset_id);
    await expectMoney(page,"Historical buys",asset.buys);
    await expectMoney(page,"Dividends",asset.dividends);
  }
  if(negativeScenario){
    const row=db.prepare("SELECT id,amount_czk,occurred_at FROM transactions WHERE kind='deposit' AND id LIKE 'bench-tx-%' AND amount_czk>0 ORDER BY id LIMIT 1").get();
    assert.ok(row);
    try{
      assert.equal(db.prepare("UPDATE transactions SET amount_czk=NULL WHERE id=? AND amount_czk=?").run(row.id,row.amount_czk).changes,1);
      const partial=readAccountingOracle(db);
      assert.equal(partial.missing,1);assert.equal(partial.net,expected.net-row.amount_czk);
      await go(page,base,"/performance");
      await page.getByText("Celkový výkon je dočasně neúplný",{exact:true}).waitFor({state:"visible"});
      assert.equal(await stat(page,"Odhad zisku"),"—");assert.equal(await stat(page,"XIRR"),"—");
      await expectMoney(page,"Známé čisté vklady",partial.net);
      await go(page,base,"/history");
      await page.getByText("Část historie má nedoložené údaje",{exact:true}).waitFor({state:"visible"});
      await expectMoney(page,"Známé čisté vklady",partial.net);
      await csvCheck(base,partial);
      await go(page,base,"/reports");
      const partialYear=row.occurred_at.slice(0,4);
      await annual.getByLabel("Rok",{exact:true}).selectOption(partialYear);
      await annual.getByLabel("Platforma",{exact:true}).selectOption("trading212");
      assert.equal(await annual.locator('[data-annual-report-total="Chybějící CZK převody"]').innerText(),"1");
      assert.match(await annual.locator("[data-annual-report-scope-status]").innerText(),/pouze známé součty/);
      const [partialDownload]=await Promise.all([page.waitForEvent("download",{timeout:15000}),selectedExport.click()]);
      try{
       assert.equal(await partialDownload.failure(),null);
       const scopedPartial={csvRows:partial.csvRows.filter(csvRow=>csvRow.startsWith(partialYear+";trading212;"))};
       assert.equal(scopedPartial.csvRows.length,1);
       assert.equal(scopedPartial.csvRows[0].split(";").at(-1),"1");
       assertAnnualCsv(await readFile(await partialDownload.path(),"utf8"),scopedPartial);
      }finally{await partialDownload.delete();}
    }finally{
      db.prepare("UPDATE transactions SET amount_czk=? WHERE id=?").run(row.amount_czk,row.id);
    }
    assert.deepEqual(readAccountingOracle(db),expected);
    await go(page,base,"/performance");await expectMoney(page,"Odhad zisku",expected.profit);
  }
  return {dashboard:true,performance:true,history:true,annualCsvRows:expected.csvRows.length,annualUi:true,allAnnualFields:true,filteredCsvDownload:true,partialCsvDownload:negativeScenario,instrumentDetails:expected.instruments.length,missingDepositScenario:negativeScenario,restored:true};
 }finally{db.close();}
}
