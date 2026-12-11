import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createRequire} from "node:module";
import {join} from "node:path";
import {go,stat,expectMoney,csvCheck,assertAnnualCsv} from "./benchmark-accounting.mjs";
import {readFile} from "node:fs/promises";

// Explicit scenario, not generated from production accounting rules.
export const ACCOUNTS=[
 ["invest","trading212","brokerage","USD",32000],
 ["cfd","trading212","brokerage","USD",8000],
 ["kraken","kraken","crypto","EUR",22000],
 ["investown","investown","p2p","CZK",18000],
 ["mintos","mintos","p2p","EUR",12000],
];
// id, account, kind, currency, native amount, recorded CZK, category, scope
export const MOVEMENTS=[
 ["d1","invest","deposit","USD",1000,25000,"cash_in_external","external"],
 ["w1","invest","withdrawal","USD",-100,-2500,"cash_out_external","external"],
 ["i1","invest","transfer","USD",-200,-5000,"internal_transfer:cfd","internal"],
 ["i2","cfd","transfer","USD",200,5000,"internal_transfer:cfd","internal"],
 ["r1","invest","income","USD",20,500,"card_cashback","external"],
 ["div1","invest","dividend","USD",40,1000,null,"not_applicable"],
 ["div2","invest","dividend","USD",-4,-100,null,"not_applicable"],
 ["tax1","invest","fee","USD",-6,-150,"withholding_tax","not_applicable"],
 ["tax2","invest","fee","USD",2,50,"withholding_tax","not_applicable"],
 ["buy1","invest","buy","USD",-400,-10000,null,"not_applicable"],
 ["sell1","invest","sell","USD",200,5000,null,"not_applicable"],
 ["kd","kraken","deposit","EUR",800,20000,null,"external"],
 ["kw","kraken","withdrawal","EUR",-40,-1000,null,"external"],
 ["kb","kraken","buy","EUR",-400,-10000,null,"not_applicable"],
 ["id","investown","deposit","CZK",15000,15000,null,"external"],
 ["idrev","investown","deposit","CZK",-1000,-1000,null,"external"],
 ["iw","investown","withdrawal","CZK",-2000,-2000,null,"external"],
 ["iwrev","investown","withdrawal","CZK",500,500,null,"external"],
 ["ii","investown","interest","CZK",800,800,null,"not_applicable"],
 ["iirev","investown","interest","CZK",-100,-100,null,"not_applicable"],
 ["if","investown","fee","CZK",-100,-100,null,"not_applicable"],
 ["ifrev","investown","fee","CZK",20,20,null,"not_applicable"],
 ["ip","investown","transfer","CZK",-6000,-6000,"Investice","not_applicable"],
 ["ipr","investown","transfer","CZK",500,500,"Investice","not_applicable"],
 ["ir","investown","transfer","CZK",1500,1500,"Splacení jistiny","not_applicable"],
 ["io","investown","transfer","CZK",-2000,-2000,"Nabídka ke koupi","not_applicable"],
 ["ior","investown","transfer","CZK",500,500,"Vrácení nabídky","not_applicable"],
 ["md","mintos","deposit","EUR",400,10000,null,"external"],
 ["mdrev","mintos","deposit","EUR",-20,-500,null,"external"],
 ["mw","mintos","withdrawal","EUR",-40,-1000,null,"external"],
 ["mi","mintos","interest","EUR",24,600,null,"not_applicable"],
 ["mirev","mintos","interest","EUR",-4,-100,null,"not_applicable"],
 ["mf","mintos","fee","EUR",-4,-100,null,"not_applicable"],
 ["mfrev","mintos","fee","EUR",1,25,null,"not_applicable"],
];
// Expected values deliberately literal, independent of production code.
// Contributions: 22500 + 19000 + 12500 + 8500 = 62500.
// The arithmetic residual is 29000, but Invest API cannot certify CFD history.
// Keep the full portfolio return unknown; verify supported account returns below.
export function expectedMixed(asOf){
 const y=asOf.slice(0,4);
 return {value:92000,net:62500,profit:null,investProfit:14000,krakenProfit:3000,investownProfit:5500,mintosProfit:3500,reward:500,deposits:68500,withdrawals:6000,
  csvRows:[
   y+";investown;700;0;0;0;0;0;80;0;14000;1500;5500;1500;2000;500;13;0",
   y+";kraken;0;0;0;0;0;10000;0;0;20000;1000;0;0;0;0;3;0",
   y+";mintos;500;0;0;0;0;0;75;0;9500;1000;0;0;0;0;7;0",
   y+";trading212;0;900;500;0;5000;10000;0;100;25000;2500;0;0;0;0;11;0",
  ]};
}
export function insertMixedMovements(db,asOf){
 const put=db.prepare("INSERT INTO transactions(id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,category,flow_scope) VALUES(?,?,?,?,?,?,?,?,?,?,?)");
 const providers=new Map(ACCOUNTS.map(a=>[a[0],a[1]]));
 for(const [id,account,kind,currency,amount,czk,category,scope] of MOVEMENTS)
   put.run("mixed-"+id,providers.get(account),"mixed-"+account,"fixture:"+id,kind,asOf.slice(0,4)+"-01-01T10:00:00Z",currency,amount,czk,category,scope);
}
export function seedMixedAccounting(file,asOf){
 assert.ok(file.includes("financeos-bench-mixed-"));
 const db=new DatabaseSync(file);
 try{
  db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
  try{
   assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,0);
   assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE provider<>'manual'").get().n,0);
   const put=db.prepare("INSERT INTO accounts(id,provider,external_id,name,type,currency,total_value_czk,cash_value_czk,total_value,cash_value,updated_at,raw_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
   const snap=db.prepare("INSERT INTO snapshots(account_id,recorded_at,total_value_czk,cash_value_czk,invested_value_czk,source,quality) VALUES(?,?,?,?,0,'provider','verified')");
   for(const [id,provider,type,currency,value] of ACCOUNTS){
    const native=value/(currency==="CZK"?1:25),stamp=asOf+"T12:00:00Z";
    put.run("mixed-"+id,provider,"fixture:"+id,"MIXED "+id,type,currency,value,value,native,native,stamp,JSON.stringify({
      statementLastDate:asOf,
      ...(provider==="mintos"?{
       historyCoverageVersion:1,historyCoverage:"complete-from-inception",lifetimeComplete:true,
       valuationStatus:"complete",currentValueSource:"complete-statement",
      }:{}),
    }));
    snap.run("mixed-"+id,stamp,value,value);
   }
   insertMixedMovements(db,asOf);
   // This synthetic evidence belongs to Invest only. It must not certify the
   // separate retained CFD account or manufacture full-portfolio performance.
   const putState=db.prepare("INSERT INTO provider_sync_state(provider,key,value,updated_at) VALUES('trading212',?,?,?)");
   for(const [key,value] of Object.entries({
     card_account_id:"mixed-invest",
     "history_v3:orders:complete":"true","history_v3:dividends:complete":"true","history_v3:cash:complete":"true",
     card_export_backfill_version:"v3",card_export_backfill_complete_v3:"true",
     card_export_backfill_end_v3:"2015-01-01T00:00:00.000Z",
   }))putState.run(key,value,asOf+"T12:00:00Z");
   db.exec("COMMIT");
  }catch(error){db.exec("ROLLBACK");throw error;}
 }finally{db.close();}
}

const annualFields=["interestCzk","dividendsCzk","incomeCzk","giftsCzk","salesCzk","purchasesCzk","feesCzk","withholdingTaxCzk","depositsCzk","withdrawalsCzk","principalInvestedCzk","principalReturnedCzk","offerReservedCzk","offerReleasedCzk"];
function reportMoney(value){
 assert.match(value,/^-?[\d\s\u00a0\u202f]+(?:,\d{1,2})?\s*Kč$/u);
 return Number(value.replace(/[\s\u00a0\u202f]/g,"").replace("Kč","").replace(",","."));
}
async function checkMixedAnnualReports(page,base,db,e,asOf){
 const year=asOf.slice(0,4);
 await go(page,base,"/reports");
 const annual=page.locator("[data-annual-report-explorer]");
 await annual.getByLabel("Rok",{exact:true}).selectOption(year);
 await annual.getByRole("button",{name:"Všechny typy pohybů",exact:true}).click();
 await annual.getByRole("button",{name:/^Další typy pohybů/}).click();
 const parsed=e.csvRows.map(row=>row.split(";"));
 const totals=annualFields.map((_,i)=>parsed.reduce((sum,row)=>sum+Number(row[i+2]),0));
 const checkFields=async(container,values)=>{
  assert.equal(await container.locator("[data-annual-report-field]").count(),14);
  for(const [i,key] of annualFields.entries())
   assert.equal(reportMoney(await container.locator('[data-annual-report-field="'+key+'"]').innerText()),values[i],key);
 };
 const checkTotals=async(values)=>{
  for(const [i,key] of annualFields.entries()){
   const labels={interestCzk:"Úroky",dividendsCzk:"Dividendy",salesCzk:"Příjmy z prodejů"};
   const el=labels[key]?annual.locator('[data-annual-report-total="'+labels[key]+'"]'):annual.locator('[data-annual-report-detail-total="'+key+'"]');
   assert.equal(reportMoney(await el.innerText()),values[i],key+" total");
  }
 };
 await checkTotals(totals);
 for(const row of parsed)await checkFields(annual.locator('[data-annual-report-row="'+row[0]+":"+row[1]+'"]'),row.slice(2,16).map(Number));
 await page.setViewportSize({width:390,height:900});
 try{
  for(const row of parsed)await checkFields(annual.locator('[data-annual-report-card="'+row[0]+":"+row[1]+'"]'),row.slice(2,16).map(Number));
  for(const row of parsed){
   await annual.getByLabel("Platforma",{exact:true}).selectOption(row[1]);
   await checkTotals(row.slice(2,16).map(Number));
   const link=annual.locator("[data-annual-report-filtered-export]");
   const [download]=await Promise.all([page.waitForEvent("download",{timeout:15000}),link.click()]);
   try{
    assert.equal(await download.failure(),null);
    assertAnnualCsv(await readFile(await download.path(),"utf8"),{csvRows:[row.join(";")]});
   }finally{await download.delete();}
  }
 }finally{await page.setViewportSize({width:1440,height:1000});}
 // The otherwise absent gift category and fractional display are covered
 // in a strictly isolated fixture; no real user data and no changed baseline.
 const id="mixed-annual-fractional-gift";
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE id=?").get(id).n,0);
 try{
  assert.equal(db.prepare("INSERT INTO transactions(id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,category,flow_scope) VALUES(?,'trading212','mixed-invest',?,'gift',?,'CZK',12.34,12.34,NULL,'not_applicable')").run(id,id,year+"-01-02T10:00:00Z").changes,1);
  await go(page,base,"/reports");
  await annual.getByLabel("Platforma",{exact:true}).selectOption("trading212");
  await annual.getByRole("button",{name:"Všechny typy pohybů",exact:true}).click();
  await annual.getByRole("button",{name:/^Další typy pohybů/}).click();
  const values=parsed.find(row=>row[1]==="trading212").slice(2,16).map(Number);
  values[3]=12.34;
  await checkFields(annual.locator('[data-annual-report-row="'+year+':trading212"]'),values);
  await checkTotals(values);
  const csvRow=parsed.find(row=>row[1]==="trading212").slice();
  csvRow[5]="12.34";csvRow[16]=String(Number(csvRow[16])+1);
  const response=await fetch(base+"/api/export/annual-report?year="+year+"&provider=trading212");
  assert.equal(response.status,200);assertAnnualCsv(await response.text(),{csvRows:[csvRow.join(";")]});
 }finally{db.prepare("DELETE FROM transactions WHERE id=?").run(id);}
 await csvCheck(base,e);
 const invalidId="mixed-annual-invalid-date";
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE id=?").get(invalidId).n,0);
 try{
  assert.equal(db.prepare("INSERT INTO transactions(id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,category,flow_scope) VALUES(?,'trading212','mixed-invest',?,'dividend',?,'CZK',999,999,NULL,'not_applicable')").run(invalidId,invalidId,year+"-02-30T10:00:00Z").changes,1);
  await go(page,base,"/reports");
  assert.equal(await annual.locator("[data-annual-unassigned-dates]").getAttribute("data-annual-unassigned-dates"),"1");
  const monthly=page.getByRole("region",{name:"Měsíční investiční příjmy",exact:true});
  assert.equal(await monthly.locator("[data-income-unassigned-dates]").getAttribute("data-income-unassigned-dates"),"1");
  const ytd=monthly.getByRole("region",{name:"Meziroční porovnání investičních příjmů",exact:true});
  await ytd.getByRole("button",{name:"Načíst meziroční porovnání",exact:true}).click();
  await ytd.locator('[data-income-ytd-unassigned="1"]').waitFor({state:"visible"});
  assert.match(await ytd.locator('[data-income-ytd="dividend"] [data-income-ytd-delta]').innerText(),/Nedoloženo/);
  const calendar=monthly.getByRole("region",{name:"Historický dividendový kalendář",exact:true});
  await calendar.getByRole("button",{name:"Načíst kalendář",exact:true}).click();
  await calendar.locator('[data-income-calendar-unassigned="1"]').waitFor({state:"visible"});
  const detail=monthly.getByRole("region",{name:"Dividendy podle instrumentů",exact:true});
  await detail.getByRole("button",{name:"Načíst dividendy podle instrumentů",exact:true}).click();
  await detail.locator('[data-dividend-unassigned-dates="1"]').waitFor({state:"visible"});
  await monthly.getByLabel("Poskytovatel příjmů",{exact:true}).selectOption("investown");
  assert.equal(await detail.locator("[data-dividend-unassigned-dates]").count(),0);
  await monthly.getByLabel("Poskytovatel příjmů",{exact:true}).selectOption("trading212");
  assert.equal(await detail.locator("[data-dividend-unassigned-dates]").getAttribute("data-dividend-unassigned-dates"),"1");
  await annual.getByLabel("Platforma",{exact:true}).selectOption("investown");
  assert.equal(await annual.locator("[data-annual-unassigned-dates]").count(),0);
  await annual.getByLabel("Platforma",{exact:true}).selectOption("trading212");
  assert.equal(await annual.locator("[data-annual-unassigned-dates]").getAttribute("data-annual-unassigned-dates"),"1");
  for(const [query,count,rows] of [["","1",e.csvRows],["?year="+year+"&provider=trading212","1",e.csvRows.filter(row=>row.includes(";trading212;"))],["?provider=investown","0",e.csvRows.filter(row=>row.includes(";investown;"))]]){
   const response=await fetch(base+"/api/export/annual-report"+query);
   assert.equal(response.status,200);
   assert.equal(response.headers.get("x-financeos-unassigned-date-count"),count);
   assertAnnualCsv(await response.text(),{csvRows:rows});
  }
 }finally{db.prepare("DELETE FROM transactions WHERE id=?").run(invalidId);}
 await csvCheck(base,e);
 return {providers:4,moneyFields:14,mobileCards:true,filteredDownloads:4,fractionalGift:true,unassignedDateDisclosure:true,restored:true};
}

// Read-only evidence checks against an isolated mixed-provider fixture. The
// independently chosen malformed rows never belong to any selected year.
async function checkMixedTaxDates(page,base,db,asOf,e){
 const year=asOf.slice(0,4);
 const url=base+"/api/export/tax-evidence?year="+year;
 const load=async()=>{const r=await fetch(url,{cache:"no-store"});assert.equal(r.status,200);assert.equal(r.headers.get("x-content-type-options"),"nosniff");return r.json();};
 const stable=data=>{const rest={...data};delete rest.exportedAt;return rest;};
 const before=await load();
 for(const key of ["securities","grossSales","distributions","crypto"])assert.equal(before[key].unassignedDateCount,0,key);
 const rows=[
  ["mixed-tax-invalid-distribution","trading212","mixed-invest","dividend",year+"-02-30T10:00:00Z",999,null],
  ["mixed-tax-invalid-withholding","trading212","mixed-invest","fee",year+"-01-01junk",-999,"withholding_tax"],
  ["mixed-tax-invalid-sale","trading212","mixed-invest","sell","9999-99-99",999,null],
  ["mixed-tax-invalid-crypto","kraken","mixed-kraken","transfer","9999-99-99",999,null],
 ];
 const put=db.prepare("INSERT INTO transactions(id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,category,flow_scope,quantity,raw_json) VALUES(?,?,?,?,?,?,'CZK',?,?,?,'not_applicable',1,?)");
 const count=db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE id=?");
 const erase=db.prepare("DELETE FROM transactions WHERE id=?");
 for(const [id] of rows)assert.equal(count.get(id).n,0);
 try{
  for(const [id,provider,account,kind,date,amount,category] of rows)assert.equal(put.run(id,provider,account,id,kind,date,amount,amount,category,'{"private_marker":"TAX_RAW_DO_NOT_EXPORT"}').changes,1);
  const after=await load();
  assert.equal(after.distributions.unassignedDateCount,2);
  assert.deepEqual(after.distributions.unassignedDatesByProvider,[{provider:"trading212",kind:"distribution",count:1},{provider:"trading212",kind:"withholding",count:1}]);
  assert.equal(after.grossSales.unassignedDateCount,1);
  assert.deepEqual(after.grossSales.unassignedDatesByProvider,[{provider:"trading212",count:1}]);
  assert.equal(after.securities.unassignedDateCount,1);assert.equal(after.securities.unassignedSaleCount,1);
  assert.equal(after.crypto.unassignedDateCount,1);assert.equal(after.crypto.unassignedSaleCount,0);
  // Known dated amounts and counts cannot increase by the injected 999 CZK.
  for(const key of ["counts","tax","totals","recordCount","details"])assert.deepEqual(after.distributions[key],before.distributions[key],key);
  for(const key of ["saleCount","candidateCount","currencies","details"])assert.deepEqual(after.grossSales[key],before.grossSales[key],key);
  assert.equal(after.securities.saleCount,before.securities.saleCount);
  assert.equal(after.securities.annual.knownSaleProceedsCzk,before.securities.annual.knownSaleProceedsCzk);
  assert.equal(after.crypto.saleCount,before.crypto.saleCount);
  assert.equal(after.crypto.transferCount,before.crypto.transferCount);
  assert.deepEqual(after.crypto.movementDetails,before.crypto.movementDetails);
  for(const [id] of rows)assert.ok(!JSON.stringify(after).includes(id));
  assert.ok(!JSON.stringify(after).includes("TAX_RAW_DO_NOT_EXPORT"));
  const regions=[
   ["FIFO evidence obchodů","Načíst FIFO evidenci","data-fifo-unassigned-dates","1"],
   ["Podklady pro hodnotový test","Načíst hrubou evidenci","data-gross-sale-unassigned-dates","1"],
   ["Dividendové daňové podklady","Načíst dividendové podklady","data-distribution-unassigned-dates","2"],
   ["Kryptoměnové daňové podklady","Načíst kryptoměnovou evidenci","data-crypto-tax-unassigned-dates","1"],
  ];
  await page.setViewportSize({width:390,height:900});
  await go(page,base,"/reports");
  await page.getByLabel("Rok prodejů",{exact:true}).selectOption(year);
  for(const [name,button,attribute,n] of regions){
   const region=page.getByRole("region",{name,exact:true});
   await region.getByRole("button",{name:button,exact:true}).click();
   await region.locator("["+attribute+'="'+n+'"]').waitFor({state:"visible"});
  }
  // Anchors preserve loaded evidence and do not request new reports.
  const navigation=page.getByRole("navigation",{name:"Rychlé sekce reportů",exact:true});
  const taxNavigation=page.getByRole("navigation",{name:"Rychlé sekce daňových podkladů",exact:true});
  const assertLinks=async(nav,expected)=>{
   assert.equal(await nav.getByRole("link").count(),expected.length);
   for(const id of expected){
    assert.equal(await nav.locator('a[href="#'+id+'"]').count(),1);
    assert.equal(await page.locator('[id="'+id+'"]').count(),1);
   }
  };
  await assertLinks(navigation,["reports-income","reports-annual","reports-trading212","reports-kraken","reports-tax","reports-limitations"]);
  await assertLinks(taxNavigation,["tax-export","tax-fifo","tax-gross","tax-distribution","tax-crypto"]);
  let reportRequests=0;
  const observe=request=>{if(new URL(request.url()).pathname.startsWith("/api/reports/"))reportRequests++;};
  page.on("request",observe);
  try{
   await navigation.getByRole("link",{name:"FIFO a daňové podklady",exact:true}).click();
   await page.waitForURL(/#reports-tax$/);
   await taxNavigation.getByRole("link",{name:"Distribuce a daně",exact:true}).click();
   await page.waitForURL(/#tax-distribution$/);
   assert.equal(await page.getByLabel("Rok prodejů",{exact:true}).inputValue(),year);
   assert.equal(reportRequests,0);
   for(const label of ["Tabulka FIFO prodejů","Tabulka hrubých prodejů","Tabulka dividendových podkladů"]){
    const table=page.getByRole("region",{name:label,exact:true});
    await table.focus();
    assert.ok(await table.evaluate(el=>document.activeElement===el&&el.scrollWidth>el.clientWidth),label);
    await table.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
    assert.ok(await table.evaluate(el=>el.scrollLeft>0),label);
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"reports mobile overflow");
   await taxNavigation.getByRole("link",{name:"Export JSON",exact:true}).click();
   await page.waitForURL(/#tax-export$/);
  }finally{page.off("request",observe);}
  const link=page.locator("[data-tax-evidence-export]");
  const [download]=await Promise.all([page.waitForEvent("download",{timeout:15000}),link.click()]);
  try{
   assert.equal(await download.failure(),null);
   assert.match(download.suggestedFilename(),new RegExp("^financeos-tax-evidence-"+year+"-"));
   const downloaded=JSON.parse(await readFile(await download.path(),"utf8"));
   assert.deepEqual(stable(downloaded),stable(after));
  }finally{await download.delete();}
 }finally{
  for(const [id] of rows)erase.run(id);
  await page.setViewportSize({width:1440,height:1000});
 }
 assert.deepEqual(stable(await load()),stable(before));
 await csvCheck(base,e);
 await go(page,base,"/reports");
 await page.getByLabel("Rok prodejů",{exact:true}).selectOption(year);
 for(const [button,attribute,ready] of [
  ["Načíst FIFO evidenci","data-fifo-unassigned-dates","[data-fifo-annual=proceeds]"],
  ["Načíst hrubou evidenci","data-gross-sale-unassigned-dates","[data-gross-sale-coverage]"],
  ["Načíst dividendové podklady","data-distribution-unassigned-dates","[data-distribution-tax]"],
  ["Načíst kryptoměnovou evidenci","data-crypto-tax-unassigned-dates","[data-crypto-tax-net]"],
 ]){
  await page.getByRole("button",{name:button,exact:true}).click();
  await page.locator(ready).waitFor({state:"visible"});
  assert.equal(await page.locator("["+attribute+"]").count(),0);
 }
 return {fourTaxModels:true,unknownYearCounts:true,unchangedDatedEvidence:true,mobile:true,reportNavigation:true,keyboardTables:true,jsonDownload:true,rawExcluded:true,restored:true};
}


async function checkMixedIncomeAuditTables(page,base,db,asOf){
 const year=asOf.slice(0,4);
 // The cash audit intentionally includes only actual Trading 212 order identities.
 // Give two existing synthetic trade rows explicit order identities temporarily.
 const ids=["mixed-buy1","mixed-sell1"];
 const read=db.prepare("SELECT * FROM transactions WHERE id=?");
 const original=ids.map(id=>read.get(id));
 assert.deepEqual(original.map(row=>[row.id,row.provider,row.kind,row.external_id]),[
  ["mixed-buy1","trading212","buy","fixture:buy1"],
  ["mixed-sell1","trading212","sell","fixture:sell1"],
 ]);
 const update=db.prepare("UPDATE transactions SET external_id=? WHERE id=?");
 const audit=async()=>{
  const response=await fetch(base+"/api/reports/trading212-cash-audit?year="+year,{cache:"no-store"});
  assert.equal(response.status,200);
  return response.json();
 };
 const before=await audit();
 assert.equal(before.count,0);
 await page.setViewportSize({width:390,height:900});
 try{
  for(const row of original)assert.equal(update.run("order:fixture:"+row.id,row.id).changes,1);
  const populated=await audit();
  assert.equal(populated.count,2);
  assert.deepEqual(populated.details.map(row=>row.id).sort(),[...ids].sort());
  assert.equal(populated.counts.unresolved,2);
  await go(page,base,"/reports");
  const monthly=page.getByRole("region",{name:"Měsíční investiční příjmy",exact:true});
  await monthly.getByLabel("Poskytovatel příjmů",{exact:true}).selectOption("trading212");
  const ytd=monthly.getByRole("region",{name:"Meziroční porovnání investičních příjmů",exact:true});
  await ytd.getByRole("button",{name:"Načíst meziroční porovnání",exact:true}).click();
  await ytd.getByLabel("Poskytovatel meziročního porovnání",{exact:true}).selectOption("trading212");
  const cash=page.getByRole("region",{name:"Audit částek Trading 212",exact:true});
  await cash.getByLabel("Rok auditu",{exact:true}).selectOption(year);
  await cash.getByRole("button",{name:"Načíst audit částek",exact:true}).click();
  await cash.locator("[data-t212-cash-audit-count]").waitFor({state:"visible"});
  for(const id of ids)await cash.locator('[data-t212-cash-row="'+id+'"]').waitFor({state:"visible"});
  for(const [label,expectedRows] of [["Tabulka měsíčních příjmů",12],["Tabulka meziročního porovnání",2],["Tabulka auditu Trading 212",2]]){
   const region=page.getByRole("region",{name:label,exact:true});
   await region.waitFor({state:"visible"});
   assert.equal(await region.locator("tbody tr").count(),expectedRows,label);
   await region.focus();
   assert.ok(await region.evaluate(el=>document.activeElement===el&&el.scrollWidth>el.clientWidth),label);
   await region.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
   assert.ok(await region.evaluate(el=>el.scrollLeft>0),label);
  }
  assert.equal(await monthly.getByLabel("Poskytovatel příjmů",{exact:true}).inputValue(),"trading212");
  assert.equal(await ytd.getByLabel("Poskytovatel meziročního porovnání",{exact:true}).inputValue(),"trading212");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"income/audit mobile overflow");
 }finally{
  for(const row of original)assert.equal(update.run(row.external_id,row.id).changes,1);
  await page.setViewportSize({width:1440,height:1000});
 }
 assert.deepEqual(ids.map(id=>read.get(id)),original);
 assert.deepEqual(await audit(),before);
 return {threeTables:true,exactRowCounts:true,keyboardScroll:true,filtersPreserved:true,auditFixtureRestored:true};
}

export async function checkMixedAccounting(base,file,moduleDir,asOf){
 assert.ok(file.includes("financeos-bench-mixed-"));
 const require=createRequire(join(moduleDir,"package.json"));
 const {chromium}=require("playwright"),browser=await chromium.launch({headless:true});
 const db=new DatabaseSync(file);
 try{
  db.exec("PRAGMA busy_timeout=5000");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE id NOT LIKE 'mixed-%'").get().n,0);
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:"cs-CZ"});
  await context.route("**/*",route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const page=await context.newPage(),errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  const e=expectedMixed(asOf);
  const accountProfit=async(id,value)=>{
   const row=page.locator('tr[data-performance-account="mixed-'+id+'"]');
   await row.waitFor({state:"visible"});
   const rendered=(await row.locator("td").nth(10).innerText()).trim();
   if(value===null)assert.equal(rendered,"—");
   else assert.equal(reportMoney(rendered.replace(/^\+/,"")),value);
  };
  const partialPortfolio=async()=>{
   for(const label of ["Odhad zisku","Jednoduchý výnos","XIRR"])assert.equal(await stat(page,label),"—");
  };
  await go(page,base,"/");await expectMoney(page,"Celkový majetek",e.value);
  await go(page,base,"/performance");
  await expectMoney(page,"Investiční majetek",e.value);
  await expectMoney(page,"Známé čisté vklady",e.net);
  await expectMoney(page,"Externí odměny",e.reward);
  await partialPortfolio();
  await accountProfit("invest",e.investProfit);
  await accountProfit("cfd",null);
  await accountProfit("kraken",e.krakenProfit);
  await accountProfit("investown",e.investownProfit);
  await accountProfit("mintos",e.mintosProfit);
  await go(page,base,"/history");
  await expectMoney(page,"Známé čisté vklady",e.net);
  await expectMoney(page,"Běžné vklady",e.deposits);
  await expectMoney(page,"Běžné výběry",e.withdrawals);
  await csvCheck(base,e);
  try{
   assert.equal(db.prepare("UPDATE transactions SET amount_czk=NULL WHERE id='mixed-kd'").run().changes,1);
   await go(page,base,"/performance");
   await page.getByText("Celkový výkon je dočasně neúplný",{exact:true}).waitFor({state:"visible"});
   assert.equal(await stat(page,"Odhad zisku"),"—");
   assert.equal(await stat(page,"XIRR"),"—");
   assert.equal(await stat(page,"Jednoduchý výnos"),"—");
   await expectMoney(page,"Známé čisté vklady",42500);
  }finally{db.prepare("UPDATE transactions SET amount_czk=20000 WHERE id='mixed-kd'").run();}
  await go(page,base,"/performance");await partialPortfolio();
  await accountProfit("kraken",e.krakenProfit);
  try{
   assert.equal(db.prepare("UPDATE transactions SET amount_czk=NULL WHERE id='mixed-i1'").run().changes,1);
   await go(page,base,"/performance");
   // Internal transfer value affects account-level attribution, not total owner capital.
   await expectMoney(page,"Známé čisté vklady",e.net);
   await partialPortfolio();
   await accountProfit("invest",null);
   const account=page.locator("tr").filter({hasText:"MIXED invest"}).filter({hasNotText:"MIXED investown"});
   await account.getByText("trading212 · 3 externích toků · 1 nevyřešených toků",{exact:true}).waitFor({state:"visible"});
  }finally{db.prepare("UPDATE transactions SET amount_czk=-5000 WHERE id='mixed-i1'").run();}
  await csvCheck(base,e);
  const annualReports=await checkMixedAnnualReports(page,base,db,e,asOf);
  const incomeAuditTables=await checkMixedIncomeAuditTables(page,base,db,asOf);
  const taxDates=await checkMixedTaxDates(page,base,db,asOf,e);
  assert.deepEqual(errors,[]);
  return {annualReports,taxDates,incomeAuditTables,providers:4,accounts:5,transactions:MOVEMENTS.length,nativeCurrencies:3,annualCsvRows:4,missingContribution:true,accountOnlyTransferGap:true,cfdHistoryUnverified:true,supportedAccountReturnsVerified:true,restored:true};
 }finally{db.close();await browser.close();}
}
