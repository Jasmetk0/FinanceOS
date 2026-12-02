import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";

export async function checkLocalAnalyst(page,base,file){
 assert.ok(file&&/financeos-bench-/.test(file),"Only use an isolated benchmark database");
 const db=new DatabaseSync(file,{readOnly:true});
 let oracle;
 try{
   const values=db.prepare("SELECT h.market_value_czk AS value FROM holdings h JOIN assets a ON a.id=h.asset_id JOIN accounts ac ON ac.id=h.account_id WHERE h.market_value_czk>0 ORDER BY h.market_value_czk DESC").all().map(row=>Number(row.value));
   assert.ok(values.length>0&&values.every(Number.isFinite));
   const total=values.reduce((sum,n)=>sum+n,0);
   oracle={largest:100*(values[0]/total),topThree:100*(values.slice(0,3).reduce((sum,n)=>sum+n,0)/total)};
 }finally{db.close();}
 const endpoint=base+"/api/analyst/local";
 const rejected=await fetch(endpoint,{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"},cache:"no-store"});
 assert.equal(rejected.status,403);
 assert.match(rejected.headers.get("cache-control")??"",/no-store/);
 assert.equal((await rejected.json()).findings,undefined);

 const response=await page.goto(base+"/analyst",{waitUntil:"load",timeout:60000});
 assert.ok(response?.ok());
 const panel=page.locator("[data-local-analyst]");
 const start=panel.getByRole("button",{name:"Spustit lokální analýzu",exact:true});
 await start.waitFor({state:"visible"});
 assert.equal(await panel.locator("[data-local-finding]").count(),0);
 assert.equal(await panel.getByRole("button",{name:"Stáhnout lokální report (TXT)",exact:true}).count(),0);
 const [analysis]=await Promise.all([
   page.waitForResponse(r=>r.url()===endpoint&&r.request().method()==="GET",{timeout:60000}),
   start.click()
 ]);
 assert.equal(analysis.status(),200);
 const headers=analysis.headers();
 assert.match(headers["cache-control"]??"",/no-store/);
 assert.equal(headers["x-content-type-options"],"nosniff");
 const data=await analysis.json();
 assert.equal(data.schema,"financeos-local-analysis-v1");
 assert.deepEqual(Object.keys(data).sort(),["findings","schema"]);
 assert.deepEqual(data.findings.map(f=>f.id),["concentration","freshness","reconciliation","performance","cashflow"]);
 for(const finding of data.findings){
   assert.deepEqual(Object.keys(finding).sort(),["detail","id","status","title"]);
   assert.ok(["observed","attention","unavailable"].includes(finding.status));
   assert.equal(typeof finding.title,"string");
   assert.equal(typeof finding.detail,"string");
   const row=panel.locator('[data-local-finding="'+finding.id+'"]');
   await row.waitFor({state:"visible"});
   assert.equal(await row.getByText(finding.title,{exact:true}).count(),1);
   assert.equal(await row.getByText(finding.detail,{exact:true}).count(),1);
 }
 const pct=n=>n.toLocaleString("cs-CZ",{maximumFractionDigits:1})+" %";
 const concentration=data.findings[0];
 assert.equal(concentration.status,oracle.largest>=25?"attention":"observed");
 assert.ok(concentration.detail.includes("Největší kladná pozice: "+pct(oracle.largest)+"."));
 assert.ok(concentration.detail.includes("Tři největší: "+pct(oracle.topThree)+"."));
 const body=JSON.stringify(data);
 for(const token of ["bench-account-","bench-asset-","bench-tx-","BENCH ACCOUNT","BENCH ASSET","raw_json","externalId","apiKey"])
   assert.ok(!body.includes(token),"Unexpected private field or identifier in local analysis: "+token);
 const questions=panel.getByRole("region",{name:"Otázky lokálního analytika",exact:true});
 const requestCount={value:0};
 const countRequest=request=>{if(request.url()===endpoint)requestCount.value++;};
 page.on("request",countRequest);
 try{
   await questions.getByRole("button",{name:"Jaká je moje evidovaná míra úspor?",exact:true}).click();
   const savings=questions.locator('[data-local-answer="savings"]');
   await savings.waitFor({state:"visible"});
   assert.equal(await savings.locator("[data-answer-evidence]").count(),1);
   assert.equal(await savings.getByText(data.findings[4].detail,{exact:true}).count(),1);
   await questions.getByRole("button",{name:"Jak koncentrované jsou moje evidované pozice?",exact:true}).click();
   const risk=questions.locator('[data-local-answer="risk"]');
   await risk.waitFor({state:"visible"});
   assert.deepEqual(await risk.locator("[data-answer-evidence]").evaluateAll(nodes=>nodes.map(el=>el.getAttribute("data-answer-evidence"))),["concentration","freshness"]);
   const handoff=panel.getByRole("region",{name:"Podklad pro externího AI asistenta",exact:true});
   await handoff.getByRole("button",{name:"Zobrazit podklad otázky",exact:true}).click();
   const preview=handoff.getByRole("textbox",{name:"Přesný obsah AI podkladu",exact:true});
   const copy=handoff.getByRole("button",{name:"Zkopírovat AI podklad",exact:true});
   const consent=handoff.getByRole("checkbox");
   assert.equal(await copy.isDisabled(),true);
   const payload=JSON.parse(await preview.inputValue());
   assert.equal(payload.question.id,"risk");
   assert.deepEqual(payload.evidence,data.findings.filter(f=>["concentration","freshness"].includes(f.id)));
   await consent.check();
   assert.equal(await copy.isEnabled(),true);
   await questions.getByRole("button",{name:"Jaká je moje evidovaná míra úspor?",exact:true}).click();
   await handoff.getByRole("button",{name:"Zobrazit podklad otázky",exact:true}).click();
   assert.equal(await consent.isChecked(),false);
   assert.equal(await copy.isDisabled(),true);
   assert.deepEqual(JSON.parse(await preview.inputValue()).evidence,[data.findings[4]]);
   assert.equal(requestCount.value,0,"Switching questions and previewing handoff should reuse existing report");
 }finally{page.off("request",countRequest);}
 const button=panel.getByRole("button",{name:"Stáhnout lokální report (TXT)",exact:true});
 const [download]=await Promise.all([page.waitForEvent("download",{timeout:15000}),button.click()]);
 try{
   assert.equal(await download.failure(),null);
   const report=await readFile(await download.path(),"utf8");
   const stamp=/Přijato \(UTC\): (\d{4}-\d{2}-\d{2}T[^\r\n]+)/.exec(report);
   assert.ok(stamp&&Number.isFinite(Date.parse(stamp[1])));
   assert.equal(download.suggestedFilename(),"financeos-lokalni-analyza-"+stamp[1].slice(0,10)+".txt");
   for(const finding of data.findings){
     assert.ok(report.includes(finding.title));
     assert.ok(report.includes(finding.detail));
   }
   assert.match(report,/bez externího AI modelu/);
   assert.match(report,/osobní finanční informace/);
   for(const token of ["bench-account-","bench-asset-","bench-tx-","BENCH ACCOUNT","BENCH ASSET"])
     assert.ok(!report.includes(token));
 }finally{await download.delete();}
 // Inject a malformed success response and verify the prior report cannot
 // remain available for export or handoff. No actual database changes.
 const malformed={...data,findings:[{...data.findings[0],status:"invalid"},...data.findings.slice(1)]};
 await page.route(endpoint,route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(malformed)}));
 try{
   await start.click();
   const alert=panel.getByRole("alert");
   await alert.waitFor({state:"visible"});
   assert.equal(await alert.innerText(),"Lokální analýzu se nepodařilo sestavit.");
   assert.equal(await panel.locator("[data-local-finding]").count(),0);
   assert.equal(await panel.getByRole("button",{name:"Stáhnout lokální report (TXT)",exact:true}).count(),0);
   assert.equal(await panel.getByRole("region",{name:"Podklad pro externího AI asistenta",exact:true}).count(),0);
 }finally{await page.unroute(endpoint);}
 await start.click();
 await panel.locator('[data-local-finding="concentration"]').waitFor({state:"visible"});
 const period=panel.getByRole("combobox",{name:"Období míry úspor",exact:true});
 await period.selectOption("12");
 assert.equal(await panel.locator("[data-local-finding]").count(),0);
 assert.equal(await panel.getByRole("button",{name:"Stáhnout lokální report (TXT)",exact:true}).count(),0);
 const [extended]=await Promise.all([page.waitForResponse(r=>r.url()===endpoint+"?months=12"),start.click()]);
 assert.equal(extended.status(),200);
 const extendedData=await extended.json();
 assert.deepEqual(extendedData.findings.slice(0,4),data.findings.slice(0,4));
 await panel.locator('[data-local-finding="cashflow"]').waitFor({state:"visible"});
 await period.selectOption("3");
 assert.equal(await panel.locator("[data-local-finding]").count(),0);
 const invalid=await fetch(endpoint+"?months=12&months=3",{cache:"no-store"});
 assert.equal(invalid.status,400);
 assert.match(invalid.headers.get("cache-control")??"",/no-store/);
 await start.click();
 await panel.locator('[data-local-finding="concentration"]').waitFor({state:"visible"});

 const comparison=page.getByRole("region",{name:"Porovnání období cash flow",exact:true});
 const comparisonEndpoint=base+"/api/analyst/cash-flow-comparison?months=3";
 const privateResponse=await fetch(comparisonEndpoint,{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}});
 assert.equal(privateResponse.status,403);
 const actualComparison=await fetch(comparisonEndpoint,{cache:"no-store"});
 assert.equal(actualComparison.status,200);
 assert.match(actualComparison.headers.get("cache-control")??"",/no-store/);
 const actualEvidence=await actualComparison.json();
 assert.deepEqual(Object.keys(actualEvidence).sort(),["currentMonth","period","rows","schema"]);
 for(const row of actualEvidence.rows)assert.deepEqual(Object.keys(row).sort(),["grossCzk","month","netCzk"]);
 const testEvidence={schema:"financeos-cash-flow-comparison-v1",period:3,currentMonth:"2026-12",rows:["2026-06","2026-07","2026-08","2026-09","2026-10","2026-11"].map((month,i)=>({month,grossCzk:i<3?100:200,netCzk:i<3?20:70}))};
 await page.route(comparisonEndpoint,route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(testEvidence)}));
 try{
   await comparison.getByRole("button",{name:"Porovnat období",exact:true}).click();
   await comparison.getByText("+15 p. b.",{exact:true}).waitFor({state:"visible"});
   const warnings=comparison.getByRole("region",{name:"Upozornění z cash flow",exact:true});
   const alertStatus=id=>warnings.locator('[data-cash-flow-alert="'+id+'"]').getAttribute("data-alert-status");
   assert.equal(await warnings.locator("[data-cash-flow-alert]").count(),4);
   assert.equal(await alertStatus("coverage"),"observed");
   assert.equal(await alertStatus("savings-drop"),"observed");
   await comparison.getByRole("combobox",{name:"Délka každého období",exact:true}).selectOption("6");
   assert.equal(await comparison.getByText("+15 p. b.",{exact:true}).count(),0);
   await comparison.getByRole("combobox",{name:"Délka každého období",exact:true}).selectOption("3");
   testEvidence.rows.splice(2,1);
   await comparison.getByRole("button",{name:"Porovnat období",exact:true}).click();
   await comparison.getByText("Chybí: 2026-08",{exact:true}).waitFor({state:"visible"});
   assert.equal(await alertStatus("coverage"),"unavailable");
   assert.equal(await alertStatus("savings-drop"),"unavailable");
   assert.equal(await alertStatus("income-drop"),"unavailable");
   assert.equal(await alertStatus("negative-net"),"observed");
   testEvidence.rows.push({month:"2026-08",grossCzk:100,netCzk:20});
   for(const row of testEvidence.rows)if(row.month>="2026-09"){row.grossCzk=90;row.netCzk=-10;}
   await comparison.getByRole("button",{name:"Porovnat období",exact:true}).click();
   await warnings.locator('[data-cash-flow-alert="negative-net"][data-alert-status="attention"]').waitFor({state:"visible"});
   assert.equal(await alertStatus("savings-drop"),"attention");
   assert.equal(await alertStatus("income-drop"),"attention");
   assert.equal(await alertStatus("coverage"),"observed");
   let thresholdRequests=0;
   const countThresholdRequests=request=>{if(request.url()===comparisonEndpoint)thresholdRequests++;};
   page.on("request",countThresholdRequests);
   try{
     const savingsThreshold=warnings.getByRole("textbox",{name:"Pokles míry úspor (p. b.)",exact:true});
     const incomeThreshold=warnings.getByRole("textbox",{name:"Pokles příjmů (%)",exact:true});
     await savingsThreshold.fill("100");
     await incomeThreshold.fill("20");
     assert.equal(await alertStatus("savings-drop"),"observed");
     assert.equal(await alertStatus("income-drop"),"observed");
     assert.equal(await alertStatus("negative-net"),"attention");
     await incomeThreshold.fill("0");
     await warnings.getByRole("status").filter({hasText:"Neplatné hranice upozornění"}).waitFor({state:"visible"});
     assert.equal(await warnings.locator("[data-cash-flow-alert]").count(),0);
     await warnings.getByRole("button",{name:"Obnovit výchozí hranice",exact:true}).click();
     assert.equal(await savingsThreshold.inputValue(),"5");
     assert.equal(await incomeThreshold.inputValue(),"10");
     assert.equal(await alertStatus("savings-drop"),"attention");
     assert.equal(await alertStatus("income-drop"),"attention");
     assert.equal(thresholdRequests,0,"Changing thresholds must not refetch financial evidence");
   }finally{page.off("request",countThresholdRequests);}
   assert.equal(await comparison.getByText("+15 p. b.",{exact:true}).count(),0);
   const settingsKey="financeos.cash-flow-alert-settings.v1";
   const savingsInput=warnings.getByRole("textbox",{name:"Pokles míry úspor (p. b.)",exact:true});
   const incomeInput=warnings.getByRole("textbox",{name:"Pokles příjmů (%)",exact:true});
   await savingsInput.fill("7,5");
   await incomeInput.fill("15");
   assert.equal(await page.evaluate(k=>localStorage.getItem(k),settingsKey),null);
   await warnings.getByRole("button",{name:"Uložit hranice",exact:true}).click();
   await warnings.getByText("Hranice uloženy v tomto prohlížeči.",{exact:true}).waitFor({state:"visible"});
   assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),settingsKey),{version:1,thresholds:{savingsDropPp:7.5,incomeDropPct:15}});
   await page.reload({waitUntil:"load"});
   await comparison.getByRole("button",{name:"Porovnat období",exact:true}).click();
   await savingsInput.waitFor({state:"visible"});
   assert.equal(await savingsInput.inputValue(),"7.5");
   assert.equal(await incomeInput.inputValue(),"15");
   await savingsInput.fill("9");
   const other=await page.context().newPage();
   try{
     await other.goto(base+"/analyst",{waitUntil:"load"});
     await other.evaluate(k=>localStorage.setItem(k,JSON.stringify({version:1,thresholds:{savingsDropPp:12,incomeDropPct:25}})),settingsKey);
     await warnings.getByText(/Uložené hranice se změnily v jiné kartě/).waitFor({state:"visible"});
     assert.equal(await warnings.getByRole("button",{name:"Uložit hranice",exact:true}).isDisabled(),true);
     assert.equal(await warnings.locator("[data-cash-flow-alert]").count(),0);
     await warnings.getByRole("button",{name:"Načíst uložené hranice",exact:true}).click();
     assert.equal(await savingsInput.inputValue(),"12");
     await other.evaluate(k=>localStorage.setItem(k,"{broken"),settingsKey);
     await warnings.getByText(/Uložené nastavení je poškozené/).waitFor({state:"visible"});
     assert.equal(await warnings.locator("[data-cash-flow-alert]").count(),0);
     assert.equal(await page.evaluate(k=>localStorage.getItem(k),settingsKey),"{broken");
     page.once("dialog",dialog=>dialog.accept());
     await warnings.getByRole("button",{name:"Obnovit poškozené nastavení",exact:true}).click();
     await warnings.getByText("Výchozí hranice obnoveny.",{exact:true}).waitFor({state:"visible"});
     assert.equal(await savingsInput.inputValue(),"5");
     assert.equal(await incomeInput.inputValue(),"10");
   }finally{await other.close();}
   const history=comparison.getByRole("region",{name:"Historie upozornění cash flow",exact:true});
   const historyKey="financeos.cash-flow-alert-history.v1";
   const saveHistory=history.getByRole("button",{name:"Uložit snímek upozornění",exact:true});
   assert.equal(await page.evaluate(k=>localStorage.getItem(k),historyKey),null);
   await saveHistory.click();
   await history.getByText("Snímek upozornění uložen.",{exact:true}).waitFor({state:"visible"});
   const firstHistory=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),historyKey);
   assert.equal(firstHistory.entries.length,1);
   assert.deepEqual(firstHistory.entries[0].statuses,{coverage:"observed","negative-net":"attention","savings-drop":"attention","income-drop":"attention"});
   assert.deepEqual(Object.keys(firstHistory.entries[0]).sort(),["period","previousFrom","recentTo","savedAt","statuses","thresholds"]);
   await saveHistory.click();
   await history.getByText(/Stejný výsledek pro toto období/).waitFor({state:"visible"});
   assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),historyKey),firstHistory);
   await page.reload({waitUntil:"load"});
   assert.equal(await saveHistory.isDisabled(),true);
   await history.getByRole("button",{name:"Zobrazit historii",exact:true}).click();
   assert.equal(await history.locator("tbody tr").count(),1);
   assert.equal(await history.getByText("Ke kontrole",{exact:true}).count(),3);
   page.once("dialog",dialog=>dialog.dismiss());
   await history.getByRole("button",{name:"Smazat historii upozornění",exact:true}).click();
   assert.equal(await history.locator("tbody tr").count(),1);
   page.once("dialog",dialog=>dialog.accept());
   await history.getByRole("button",{name:"Smazat historii upozornění",exact:true}).click();
   await history.getByText("Historie odstraněna.",{exact:true}).waitFor({state:"visible"});
   assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),historyKey),{version:1,entries:[]});
 }finally{await page.unroute(comparisonEndpoint);}
 const trades=page.getByRole("region",{name:"Investiční aktivita",exact:true});
 const tradeEndpoint=base+"/api/analyst/trade-activity?months=3";
 assert.equal((await fetch(tradeEndpoint,{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
 const actualTrades=await fetch(tradeEndpoint,{cache:"no-store"});
 assert.equal(actualTrades.status,200);
 assert.match(actualTrades.headers.get("cache-control")??"",/no-store/);
 const tradeData=await actualTrades.json();
 assert.deepEqual(Object.keys(tradeData).sort(),["currentMonth","period","rows","schema"]);
 for(const row of tradeData.rows)assert.deepEqual(Object.keys(row).sort(),["count","kind","knownCount","knownCzk","month"]);
 const fixtureTrades={schema:"financeos-trade-activity-v1",period:3,currentMonth:"2026-12",rows:[{month:"2026-08",kind:"buy",count:2,knownCount:1,knownCzk:100},{month:"2026-11",kind:"buy",count:3,knownCount:2,knownCzk:200},{month:"2026-11",kind:"sell",count:1,knownCount:1,knownCzk:50}]};
 await page.route(tradeEndpoint,route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(fixtureTrades)}));
 try{
   await trades.getByRole("button",{name:"Porovnat investiční aktivitu",exact:true}).click();
   const tradeRows=trades.locator("table").first().locator("tbody tr");
   await tradeRows.getByText("200 Kč",{exact:true}).waitFor({state:"visible"});
   assert.equal(await tradeRows.count(),4);
   assert.deepEqual(await tradeRows.nth(2).locator("td").allTextContents(),["Poslední · 2026-09 – 2026-11","3","200 Kč","1"]);
   assert.equal(await tradeRows.nth(1).getByText("Nedoloženo",{exact:true}).count(),1);
   const nav=page.getByRole("navigation",{name:"Rychlé sekce finančních analýz"});
   const disclosure=page.locator("#analysis-trades");
   const summary=disclosure.locator("summary");
   assert.equal(await disclosure.evaluate(el=>el.open),true);
   const beforeCollapse=await tradeRows.allTextContents();
   let extraTradeRequests=0;
   const countTradeRequests=request=>{if(request.url()===tradeEndpoint)extraTradeRequests++;};
   page.on("request",countTradeRequests);
   try{
     await summary.focus();
     await summary.press("Space");
     assert.equal(await disclosure.evaluate(el=>el.open),false);
     await tradeRows.first().waitFor({state:"hidden"});
     await nav.getByRole("link",{name:"Nákupy a prodeje",exact:true}).click();
     assert.equal(await disclosure.evaluate(el=>el.open),true);
     await tradeRows.first().waitFor({state:"visible"});
     assert.deepEqual(await tradeRows.allTextContents(),beforeCollapse);
     assert.equal(await trades.getByRole("combobox",{name:"Délka období investiční aktivity",exact:true}).inputValue(),"3");
     await summary.click();
     assert.equal(await disclosure.evaluate(el=>el.open),false);
     await nav.getByRole("link",{name:"Nákupy a prodeje",exact:true}).click();
     assert.equal(await disclosure.evaluate(el=>el.open),true);
     assert.deepEqual(await tradeRows.allTextContents(),beforeCollapse);
     assert.equal(extraTradeRequests,0);
   }finally{page.off("request",countTradeRequests);}
    assert.equal(await nav.getByRole("link").count(),5);
    for(const href of await nav.getByRole("link").evaluateAll(links=>links.map(link=>link.getAttribute("href")))){
      assert.equal(await page.locator(href).count(),1);
    }
    const originalViewport=page.viewportSize();
    try{
      await page.setViewportSize({width:390,height:844});
      await nav.getByRole("link",{name:"Nákupy a prodeje",exact:true}).click();
      assert.equal(new URL(page.url()).hash,"#analysis-trades");
      for(const name of ["Tabulka porovnání investiční aktivity","Tabulka měsíčních nákupů a prodejů"]){
        const region=trades.getByRole("region",{name,exact:true});
        await region.focus();
        assert.equal(await region.evaluate(el=>document.activeElement===el),true);
        assert.equal(await region.evaluate(el=>el.scrollWidth>el.clientWidth),true);
        await region.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
        assert.ok(await region.evaluate(el=>el.scrollLeft>0));
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"Analysis page must not overflow viewport");
    }finally{
      if(originalViewport)await page.setViewportSize(originalViewport);
      await page.evaluate(()=>history.replaceState(null,"",location.pathname+location.search));
    }
    const timeline=trades.getByRole("region",{name:"Měsíční investiční aktivita",exact:true});
   assert.equal(await timeline.locator("[data-trade-month]").count(),6);
   assert.equal(await timeline.locator('[data-trade-month="2026-06"] [data-trade-kind="buy"]').getAttribute("data-trade-state"),"no-records");
   assert.equal(await timeline.locator('[data-trade-month="2026-11"] [data-trade-kind="buy"]').getAttribute("data-trade-state"),"partial");
   assert.equal(await timeline.locator('[data-trade-month="2026-11"] [data-trade-kind="sell"]').getAttribute("data-trade-state"),"priced");
   assert.equal(await timeline.getByText("1/3 měsíců s nákupem",{exact:true}).count(),2);
   await trades.getByRole("combobox",{name:"Délka období investiční aktivity",exact:true}).selectOption("6");
   assert.equal(await tradeRows.count(),0);
   assert.equal(await timeline.count(),0);
 }finally{await page.unroute(tradeEndpoint);}
 const capital=page.getByRole("region",{name:"Externí kapitálové toky",exact:true});
 const capitalEndpoint=base+"/api/analyst/capital-activity?months=3";
 assert.equal((await fetch(capitalEndpoint,{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
 const actualCapital=await fetch(capitalEndpoint,{cache:"no-store"});
 assert.equal(actualCapital.status,200);
 assert.match(actualCapital.headers.get("cache-control")??"",/no-store/);
 const capitalData=await actualCapital.json();
 assert.deepEqual(Object.keys(capitalData).sort(),["currentMonth","period","rows","schema"]);
 for(const row of capitalData.rows)assert.deepEqual(Object.keys(row).sort(),["count","kind","knownCount","knownCzk","legacyCount","month"]);
 const fixtureCapital={schema:"financeos-capital-activity-v1",period:3,currentMonth:"2026-12",rows:[{month:"2026-08",kind:"deposit",count:1,knownCount:1,knownCzk:100,legacyCount:0},{month:"2026-11",kind:"deposit",count:2,knownCount:1,knownCzk:200,legacyCount:1},{month:"2026-11",kind:"withdrawal",count:1,knownCount:1,knownCzk:-50,legacyCount:0},{month:"2026-11",kind:"unclassified",count:1,knownCount:0,knownCzk:0,legacyCount:0}]};
 await page.route(capitalEndpoint,route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(fixtureCapital)}));
 try{
   await capital.getByRole("button",{name:"Porovnat kapitálové toky",exact:true}).click();
   const recent=capital.locator('[data-capital-period="Poslední období"]');
   await recent.locator("[data-capital-net]").waitFor({state:"visible"});
   assert.equal(await recent.locator("[data-capital-net]").innerText(),"150 Kč");
   assert.equal(await recent.locator("[data-capital-gap]").count(),1);
   assert.equal(await recent.getByText("Neklasifikované možné toky: 1",{exact:true}).count(),1);
   assert.equal(await capital.locator('[data-capital-period="Předchozí období"] [data-capital-gap]').count(),0);
   await capital.getByRole("combobox",{name:"Délka období kapitálových toků",exact:true}).selectOption("6");
   assert.equal(await capital.locator("[data-capital-period]").count(),0);
 }finally{await page.unroute(capitalEndpoint);}
 const concentrationPanel=page.getByRole("region",{name:"Historická koncentrace oceněných instrumentů",exact:true});
 const startDate="2026-09-30",endDate="2026-11-30";
 const concentrationEndpoint=base+"/api/analyst/historical-concentration?start="+startDate+"&end="+endDate;
 assert.equal((await fetch(concentrationEndpoint,{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
 assert.equal((await fetch(concentrationEndpoint+"&start="+startDate)).status,400);
 const instrumentEndpoint=base+"/api/history/instruments?date="+endDate;
 for(const invalid of [instrumentEndpoint+"&date="+startDate,instrumentEndpoint+"&extra=1",base+"/api/history/instruments?date=2026-02-30"]){
   const response=await fetch(invalid,{cache:"no-store"});assert.equal(response.status,400);
   assert.match(response.headers.get("cache-control")??"",/no-store/);
 }
 assert.equal((await fetch(instrumentEndpoint,{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
 const instrumentResponse=await fetch(instrumentEndpoint,{cache:"no-store"});
 assert.equal(instrumentResponse.status,200);
 assert.equal(instrumentResponse.headers.get("x-content-type-options"),"nosniff");
 assert.equal((await instrumentResponse.json()).date,endDate);
 const actualConcentration=await fetch(concentrationEndpoint,{cache:"no-store"});
 assert.equal(actualConcentration.status,200);
 assert.match(actualConcentration.headers.get("cache-control")??"",/no-store/);
 assert.deepEqual(Object.keys(await actualConcentration.json()).sort(),["change","commonValuedCount","comparable","end","first","last","schema","start"]);
 let fixtureConcentration={schema:"financeos-historical-concentration-v1",start:startDate,end:endDate,first:{evidenceCount:2,valuedCount:2,largestPct:75,topThreePct:100,hhi:.625},last:{evidenceCount:2,valuedCount:2,largestPct:50,topThreePct:100,hhi:.5},commonValuedCount:2,comparable:true,change:{largestPp:-25,topThreePp:0,hhi:-.125}};
 await page.route(concentrationEndpoint,route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(fixtureConcentration)}));
 try{
   const compare=concentrationPanel.getByRole("button",{name:"Porovnat historickou koncentraci",exact:true});
   await concentrationPanel.getByLabel("Počáteční datum koncentrace",{exact:true}).fill(startDate);
   await concentrationPanel.getByLabel("Koncové datum koncentrace",{exact:true}).fill(endDate);
   await compare.click();
   const change=concentrationPanel.locator("[data-concentration-change]");
   await change.waitFor({state:"visible"});
   assert.equal(await concentrationPanel.locator("[data-concentration-date]").count(),2);
   assert.match(await change.innerText(),/-25 p\. b\./);
   const detailEndpoint=base+"/api/analyst/historical-positions?start="+startDate+"&end="+endDate;
   assert.equal((await fetch(detailEndpoint,{headers:{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"}})).status,403);
   const detailResponse=await fetch(detailEndpoint,{cache:"no-store"});
   assert.equal(detailResponse.status,200);
   assert.match(detailResponse.headers.get("cache-control")??"",/no-store/);
   assert.deepEqual(Object.keys(await detailResponse.json()).sort(),["end","rows","schema","start"]);
   const point=(quantity,closeCzk)=>({quantity,closeCzk,valueCzk:closeCzk===null?null:quantity*closeCzk,missingQuantityCount:0,otherQuantityEvents:0});
   const fixturePositions={schema:"financeos-historical-positions-v1",start:startDate,end:endDate,rows:[{assetId:"a",symbol:"SAME",first:point(2,50),last:point(3,60)},{assetId:"b",symbol:"SAME",first:point(1,100),last:null}]};
   await page.route(detailEndpoint,route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(fixturePositions)}));
   try{
     const detail=concentrationPanel.getByRole("region",{name:"Historické porovnání pozic",exact:true});
     assert.equal(await detail.locator("[data-historical-position]").count(),0);
     await detail.getByRole("button",{name:"Načíst detail historických pozic",exact:true}).click();
     const aRow=detail.locator('[data-historical-position="a"]');
     await aRow.waitFor({state:"visible"});
     assert.equal(await aRow.locator("[data-position-value-change]").innerText(),"80 Kč");
     assert.equal(await aRow.locator("[data-position-price-effect]").innerText(),"25 Kč");
     assert.equal(await aRow.locator("[data-position-quantity-effect]").innerText(),"55 Kč");
     assert.equal(await detail.locator('[data-historical-position="b"] [data-position-price-effect]').innerText(),"—");
     assert.equal(await detail.locator('[data-historical-position="b"] [data-position-quantity-effect]').innerText(),"—");
     await detail.getByText("Jak se počítá vliv ceny a množství?",{exact:true}).click();
     await detail.getByText(/Cena v Kč zahrnuje i případný měnový vliv/).waitFor({state:"visible"});
     assert.equal(await aRow.locator("[data-position-weight-change]").innerText(),"—");
     assert.equal(await detail.locator('[data-historical-position="b"] [data-position-value-change]').innerText(),"—");
     await detail.getByRole("checkbox",{name:"Pouze pozice s doloženou změnou hodnoty",exact:true}).check();
     assert.equal(await detail.locator("[data-historical-position]").count(),1);
   }finally{await page.unroute(detailEndpoint);}
   fixtureConcentration={...fixtureConcentration,commonValuedCount:1,comparable:false,change:{largestPp:null,topThreePp:null,hhi:null}};
   await compare.click();
   await concentrationPanel.locator("[data-concentration-uncomparable]").waitFor({state:"visible"});
   assert.equal(await change.count(),0);
   await concentrationPanel.getByLabel("Počáteční datum koncentrace",{exact:true}).fill(endDate);
   assert.equal(await compare.isDisabled(),true);
   assert.equal(await concentrationPanel.locator("[data-concentration-date]").count(),0);
 }finally{await page.unroute(concentrationEndpoint);}
 return {invalidReportRejected:true,localOnly:true,independentConcentration:true,renderedFindings:5,questionReuse:true,handoffScopeAndConsent:true,download:true,identifierCheck:true,calendarComparison:true,tradeActivity:true,capitalActivity:true,historicalConcentration:true};
}
