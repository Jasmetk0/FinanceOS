import {checkAccountingParity} from "./benchmark-accounting.mjs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { checkDashboardWorkspace } from "./benchmark-workspace.mjs";
import { checkInvestmentWorkspace } from "./benchmark-investments.mjs";
import { checkPlanningBackup } from "./benchmark-planning-backup.mjs";
import { checkRiskWorkers } from "./benchmark-risk-workers.mjs";
import { checkLocalAnalyst } from "./benchmark-local-analyst.mjs";
import { checkTransactionForms } from "./benchmark-transaction-forms.mjs";
import { checkXRayExpiry } from "./benchmark-xray-expiry.mjs";
import { checkHistoricalPriceImport } from "./benchmark-historical-price-import.mjs";
import { checkPerformancePresentation } from "./benchmark-performance-presentation.mjs";
import { checkLocalPortfolioReturn } from "./benchmark-local-portfolio-return.mjs";
import { historyBenchmarkEvidence } from "./benchmark-history-evidence.mjs";

export async function benchmarkBrowser(base, moduleDir, workspaceCheck=false, profileName=null,fixtureFile=null) {
  const require=createRequire(join(moduleDir,"package.json"));
  const {chromium}=require("playwright");
  const browser=await chromium.launch({headless:true});
  try {
    const context=await browser.newContext({viewport:{width:1440,height:1000},locale:"cs-CZ"});
    await context.route("**/*",route=>{
      const url=new URL(route.request().url());
      return url.origin===base?route.continue():route.abort();
    });
    const page=await context.newPage();
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    const start=performance.now();
    const response=await page.goto(base+"/performance",{waitUntil:"load",timeout:60000});
    if(!response?.ok()) throw Error("Browser performance page failed");
    const nav=await page.evaluate(()=>{
      const entry=performance.getEntriesByType("navigation")[0];
      return {domContentLoadedMs:entry.domContentLoadedEventEnd,loadMs:entry.loadEventEnd,
        responseEndMs:entry.responseEnd,transferSize:entry.transferSize};
    });
    const xirr=page.locator(".finance-stat").filter({has:page.getByText("XIRR",{exact:true})}).locator(".finance-stat-value");
    const xirrText=(await xirr.first().innerText()).trim();
    // Czech decimal and grouping separators; compare the displayed rounded
    // value across A/B builds rather than claiming exact underlying parity.
    const xirrPct=Number(xirrText.replace(/[\s\u00a0\u202f%]/g,"").replace(",",".").replace("−","-"));
    if(!/%/.test(xirrText)||!/[0-9]/.test(xirrText)||!Number.isFinite(xirrPct))
      throw Error("Fresh fixture did not exercise numeric XIRR: "+xirrText);
    const chart=page.locator(".finance-chart").first();
    const contributions=chart.getByRole("button",{name:"Čisté vklady",exact:true});
    const actionStart=performance.now();
    await contributions.click({timeout:15000});
    await page.waitForFunction(()=>[...document.querySelectorAll(".finance-chart button")]
      .some(b=>b.textContent.trim()==="Čisté vklady"&&b.getAttribute("aria-pressed")==="true"));
    const metricSwitchMs=performance.now()-actionStart;
    const svg=chart.locator('svg[tabindex="0"]');
    await svg.waitFor({state:"visible"});
    await svg.scrollIntoViewIfNeeded();
    await svg.focus();
    await svg.press("ArrowRight");
    const tooltip=chart.locator(".finance-chart-canvas .pointer-events-none").filter({hasText:"Kapitál pro P/L:"});
    await tooltip.waitFor({state:"visible",timeout:10000});
    const first=await tooltip.innerText();
    const waitForChange=previous=>page.waitForFunction(prior=>{
      const el=[...document.querySelectorAll(".finance-chart-canvas .pointer-events-none")]
        .find(e=>e.textContent.includes("Kapitál pro P/L:"));
      return el&&el.innerText!==prior;
    },previous,{timeout:10000});
    await svg.press("ArrowRight");
    await waitForChange(first);
    const second=await tooltip.innerText();
    const rect=await svg.boundingBox();
    if(!rect)throw Error("Chart has no browser bounding box");
    const pointerStart=performance.now();
    await page.mouse.move(rect.x+rect.width*0.75,rect.y+rect.height*0.5);
    await tooltip.waitFor({state:"visible",timeout:10000});
    await waitForChange(second);
    const pointerActionMs=performance.now()-pointerStart;
    if(workspaceCheck&&profileName==="small"){
      const originalViewport=page.viewportSize();
      try{
        for(const width of [390,1440]){
          await page.setViewportSize({width,height:900});
          await svg.press("Escape");
          await tooltip.waitFor({state:"detached"});
          const before=await svg.evaluate(el=>({top:el.getBoundingClientRect().top+window.scrollY,height:el.getBoundingClientRect().height}));
          await svg.press("ArrowRight");
          await tooltip.waitFor({state:"visible"});
          const after=await svg.evaluate(el=>({top:el.getBoundingClientRect().top+window.scrollY,height:el.getBoundingClientRect().height}));
          if(Math.abs(before.top-after.top)>1||Math.abs(before.height-after.height)>1)throw Error("Tooltip moved portfolio plot at "+width);
          if(!await tooltip.evaluate(el=>{const r=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();return r.left>=p.left&&r.right<=p.right+1&&r.top>=p.top&&r.bottom<=p.bottom+1&&el.scrollWidth<=el.clientWidth+1;}))throw Error("Portfolio tooltip clipped at "+width);
        }
      }finally{if(originalViewport)await page.setViewportSize(originalViewport);}
    }
    // Check actual rendered reconstruction in both builds, not just HTTP success.
    const history=await page.goto(base+"/history",{waitUntil:"load",timeout:60000});
    if(!history?.ok())throw Error("Browser history page failed");
    const reconstructed=page.getByRole("img",{name:/^(Reconstructed priced positions|Částečný odhad hodnoty pozic)$/});
    await reconstructed.waitFor({state:"visible",timeout:15000});
    if(workspaceCheck&&profileName==="small"){
      const detail=page.locator("#history-reconstruction [data-chart-detail=series]");
      await reconstructed.press("ArrowRight");
      await detail.waitFor({state:"visible"});
      await reconstructed.press("Escape");
      await detail.waitFor({state:"detached"});
    }
    const line=await reconstructed.locator('path[stroke-width="2.4"]').getAttribute("d");
    const axes=await reconstructed.locator("text").allTextContents();
    const headers=await page.locator("#history-prices thead th").allTextContents();
    const coverage=await page.locator("#history-prices tbody tr").evaluateAll(rows=>rows.map(row=>[...row.querySelectorAll("td")].map(cell=>cell.textContent??"")));
    const historyEvidence=historyBenchmarkEvidence({line,axes,headers,rows:coverage,expectedCurrent:workspaceCheck});
    const exclusionPanel=page.locator("[data-reconstruction-excluded]");
    if(await exclusionPanel.count()){
      const count=await exclusionPanel.getAttribute("data-reconstruction-excluded");
      if(count!=="0")throw Error("Clean synthetic fixture must not exclude instruments: "+count);
      if(!(await page.locator("#history-reconstruction").innerText()).includes("mezery, nikoli nuly"))throw Error("Missing reconstruction coverage disclosure");
    }

    if(workspaceCheck){
      for(const [section,expected] of [
        ["#history-flows",["Měsíc","Běžné vklady","Běžné výběry","Platby kartou","Vratky plateb kartou","Čisté vklady","Externí odměny","Přesuny Invest / CFD","Kapitál pro výpočet zisku / ztráty"]],
        ["#history-prices",["Instrument","Platforma","Počet cen","Cenové období","Bez přepočtu do CZK","Evidence množství"]],
        ["#history-coverage",["Účet","Transakce","Nejstarší transakce","Nejnovější transakce","Snímky hodnoty","Období snímků"]]
      ]){
        const headers=await page.locator(section+" thead th").allTextContents();
        if(JSON.stringify(headers)!==JSON.stringify(expected))throw Error("Unexpected localized history columns: "+section+" "+JSON.stringify(headers));
      }
      const monthlyRows=await page.locator("#history-flows tbody tr").evaluateAll(rows=>rows.map(row=>
        [...row.querySelectorAll("td")].slice(1).map(cell=>Number((cell.textContent??"").replace(/\s|Kč/g,"").replace(",",".")))));
      for(const row of monthlyRows){
        const [deposits,withdrawals,card,refunds,net,rewards,transfers,capital]=row;
        // Allow independent rounding of the displayed CZK amounts to halers.
        if(row.length!==8||!row.every(Number.isFinite)||Math.abs(deposits-withdrawals-card+refunds-net)>0.026||
            Math.abs(net+rewards+transfers-capital)>0.021)throw Error("Displayed monthly capital flows do not reconcile");
      }
      await page.getByText("Snímky hodnoty portfolia",{exact:true}).waitFor({state:"visible"});
    }
    let historyMobileTables=null;
    if(workspaceCheck&&profileName==="small"){
      const nav=page.getByRole("navigation",{name:"Rychlé sekce historie",exact:true});
      const originalViewport=page.viewportSize();
      try{
        await page.setViewportSize({width:390,height:844});
        const links=nav.getByRole("link");
        if(await links.count()!==8)throw Error("History navigation incomplete");
        for(const href of await links.evaluateAll(nodes=>nodes.map(el=>el.getAttribute("href")))){
          if(await page.locator(href).count()!==1)throw Error("Missing history anchor "+href);
        }
        await nav.getByRole("link",{name:"Pokrytí cen",exact:true}).click();
        if(new URL(page.url()).hash!=="#history-prices")throw Error("History anchor navigation failed");
        const labels=["Historie kapitálových toků","Pokrytí historickými cenami","Datové pokrytí účtů"];
        for(const label of labels){
          const region=page.getByRole("region",{name:label,exact:true});
          await region.focus();
          if(!await region.evaluate(el=>document.activeElement===el&&el.scrollWidth>el.clientWidth))throw Error("History table must be focusable and scrollable: "+label);
          await region.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
          if(!await region.evaluate(el=>el.scrollLeft>0))throw Error("History horizontal scroll failed: "+label);
        }
        if(!await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1))throw Error("History page overflows mobile viewport");
        historyMobileTables={viewport:390,anchors:8,scrollRegions:labels.length,pageOverflow:false};
      }finally{
        if(originalViewport)await page.setViewportSize(originalViewport);
        await page.evaluate(()=>history.replaceState(null,"",location.pathname+location.search));
      }
    }
    let timeMachine=null;
    if(workspaceCheck){
      const panel=page.getByRole("region",{name:"Finanční časostroj",exact:true});
      const date=panel.getByLabel("Historické datum",{exact:true});
      await date.waitFor({state:"visible"});
      const latest=await date.inputValue();
      const agePanel=panel.getByRole("region",{name:"Časostroj podle věku",exact:true});
      await agePanel.getByText("Časostroj podle věku",{exact:true}).waitFor({state:"visible"});
      // Synthetic default fixture has no birth date. Verify the setup link,
      // and use the local API to exercise a saved profile then restore it.
      const savedAge=await page.evaluate(async()=>{const r=await fetch("/api/age-goal");if(!r.ok)throw Error("age settings read");return (await r.json()).settings;});
      try{
        const result=await page.evaluate(async()=>{const r=await fetch("/api/age-goal",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({birthDate:"2000-02-29",targetAge:90,targetMonthlyIncomeCzk:50000,withdrawalRatePct:3})});return r.ok;});
        if(!result)throw Error("Synthetic age settings save failed");
        await page.reload({waitUntil:"load"});
        const ageSelect=agePanel.getByLabel("Přejít na věkový milník",{exact:true});
        await ageSelect.waitFor({state:"visible"});
        const options=await ageSelect.locator("option").evaluateAll(nodes=>nodes.map(el=>el.value).filter(Boolean));
        if(!options.length)throw Error("Missing covered age milestones");
        await ageSelect.selectOption(options[0]);
        if(await date.inputValue()!==options[0])throw Error("Age milestone date mismatch");
        if(!(await agePanel.locator("[data-time-machine-goal]").innerText()).includes("Kč"))throw Error("Missing saved goal capital");
      }finally{
        const restored=await page.evaluate(async settings=>{const r=await fetch("/api/age-goal",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(settings)});return r.ok;},savedAge);
        if(!restored)throw Error("Synthetic age settings restore failed");
      }
      await page.reload({waitUntil:"load"});
      const valuation=panel.locator('[data-time-machine-metric="value"] [data-time-machine-value]');
      const flows=panel.locator('[data-time-machine-metric="flows"] [data-time-machine-value]');
      if(!(await valuation.innerText()).includes("Kč")||!(await flows.innerText()).includes("Kč"))
        throw Error("Time machine fixture must exercise actual values");
      await date.fill("1900-01-01");
      await page.waitForFunction(()=>[...document.querySelectorAll("[data-time-machine-value]")].every(el=>el.textContent==="Nedoloženo"));
      await panel.getByRole("button",{name:"Poslední dostupný den",exact:true}).click();
      if(await date.inputValue()!==latest)throw Error("Time machine latest date reset failed");
      const compare=panel.getByRole("region",{name:"Porovnání historických dat",exact:true});
      await compare.getByRole("button",{name:"Porovnat dvě data",exact:true}).click();
      const startDate=compare.getByLabel("Počáteční datum",{exact:true});
      const delta=compare.locator('[data-time-comparison="value"] [data-time-comparison-delta]');
      await delta.waitFor({state:"visible"});
      const deltaText=await delta.innerText();
      if(!deltaText.includes("Kč")||Number(deltaText.replace(/[^0-9,.-]/g,"").replace(",","."))!==0||!/[0-9]/.test(deltaText))throw Error("Equal dates must have zero value delta: "+deltaText);
      await startDate.fill("1900-01-01");
      await page.waitForFunction(()=>document.querySelector('[data-time-comparison="value"] [data-time-comparison-delta]')?.textContent==="Nedoloženo");
      await startDate.fill(latest);
      await compare.getByRole("button",{name:"Skrýt porovnání",exact:true}).click();
      const instruments=panel.getByRole("region",{name:"Historická evidence instrumentů",exact:true});
      await instruments.getByRole("button",{name:"Načíst historické instrumenty",exact:true}).click();
      await instruments.locator("[data-historical-instrument]").first().waitFor({state:"visible"});
      const allocation=instruments.getByRole("region",{name:"Historická alokace oceněné části",exact:true});
      await allocation.waitFor({state:"visible"});
      await allocation.getByRole("button",{name:"Instrumenty",exact:true}).click();
      await allocation.locator("[data-historical-allocation-slice]").first().waitFor({state:"visible"});
      if(await allocation.locator("[data-historical-allocation-slice]").count()>9)throw Error("Historical chart slice cap exceeded");
      const total=allocation.locator("[data-historical-allocation-total]");
      if(!(await total.innerText()).includes("Kč"))throw Error("Historical allocation missing subtotal");
      await allocation.getByRole("button",{name:"Třídy aktiv",exact:true}).click();
      // Lexicographic ordering can place BENCH4 hundreds of rows down.
      const showMore=instruments.getByRole("button",{name:"Zobrazit další instrumenty",exact:true});
      for(let i=0;i<30&&!(await instruments.getByText("BENCH4",{exact:true}).count())&&await showMore.isVisible();i++){
        const count=await instruments.locator("[data-historical-instrument]").count();
        await showMore.click();
        await page.waitForFunction(previous=>document.querySelectorAll("[data-historical-instrument]").length>previous,count);
      }
      await instruments.getByText("BENCH4",{exact:true}).waitFor({state:"visible"});
      await date.fill("1900-01-01");
      await instruments.getByRole("button",{name:"Načíst historické instrumenty",exact:true}).click();
      await instruments.getByText("K tomuto datu není dostupná evidence obchodů nebo změn množství v podporovaných třídách.",{exact:true}).waitFor({state:"visible"});
      await allocation.waitFor({state:"detached"});
      await instruments.locator("[data-historical-allocation-empty]").waitFor({state:"visible"});
      await panel.getByRole("button",{name:"Poslední dostupný den",exact:true}).click();
      const sales=panel.getByRole("region",{name:"Co kdybych neprodal",exact:true});
      await sales.getByRole("button",{name:"Načíst historické prodeje",exact:true}).click();
      const saleSelect=sales.getByRole("combobox",{name:"Vyber prodej",exact:true});
      await saleSelect.waitFor({state:"visible"});
      const saleIds=await saleSelect.locator("option").evaluateAll(nodes=>nodes.map(el=>el.value).filter(Boolean));
      if(!saleIds.length||saleIds.length>100)throw Error("Unexpected bounded sale choices");
      await saleSelect.selectOption(saleIds[0]);
      const recorded=sales.locator('[data-sale-scenario="amount"]');
      await recorded.waitFor({state:"visible"});
      if(!(await recorded.innerText()).includes("Kč"))throw Error("Synthetic sale missing recorded amount");
      await date.fill("1900-01-01");
      await sales.getByRole("button",{name:"Načíst historické prodeje",exact:true}).click();
      await sales.getByText("Před tímto datem nejsou evidovány žádné podporované prodeje.",{exact:true}).waitFor({state:"visible"});
      await panel.getByRole("button",{name:"Poslední dostupný den",exact:true}).click();
      timeMachine=true;
    }
    let monthlyIncome=null;
    if(workspaceCheck){
      const response=await page.goto(base+"/reports",{waitUntil:"load"});
      if(!response?.ok())throw Error("Reports navigation failed");
      const income=page.getByRole("region",{name:"Měsíční investiční příjmy",exact:true});
      await income.waitFor({state:"visible"});
      if(await income.locator("[data-income-month]").count()!==12)throw Error("Expected twelve calendar months");
      const dividends=income.locator('[data-income-total="dividend"]');
      const before=await dividends.innerText();
      if(!before.includes("Kč"))throw Error("Synthetic dividend evidence missing");
      await income.getByRole("combobox",{name:"Poskytovatel příjmů",exact:true}).selectOption("manual");
      if(await dividends.innerText()!==before)throw Error("Single provider must match overall total");
      const detail=income.getByRole("region",{name:"Dividendy podle instrumentů",exact:true});
      await detail.getByRole("button",{name:"Načíst dividendy podle instrumentů",exact:true}).click();
      await detail.locator("[data-dividend-instrument]").first().waitFor({state:"visible"});
      const ids=await detail.locator("[data-dividend-instrument]").evaluateAll(nodes=>nodes.map(el=>el.getAttribute("data-dividend-instrument")));
      if(ids.length>30||new Set(ids).size!==ids.length)throw Error("Dividend identity/pagination mismatch");
      await income.getByRole("combobox",{name:"Poskytovatel příjmů",exact:true}).selectOption("");
      await detail.locator("[data-dividend-instrument]").first().waitFor({state:"visible"});
      const allIds=await detail.locator("[data-dividend-instrument]").evaluateAll(nodes=>nodes.map(el=>el.getAttribute("data-dividend-instrument")));
      if(JSON.stringify(ids)!==JSON.stringify(allIds))throw Error("Single provider dividend detail mismatch");
      const badDividend="**/api/reports/dividend-instruments?*";
      await page.route(badDividend,async route=>{
        const upstream=await route.fetch(),body=await upstream.json();
        if(!upstream.ok()||!body.rows.length)throw Error("Dividend fixture unavailable");
        body.rows.push({...body.rows[0]});
        await route.fulfill({response:upstream,json:body});
      });
      await detail.getByRole("button",{name:"Obnovit dividendy podle instrumentů",exact:true}).click();
      await detail.getByRole("alert").waitFor({state:"visible"});
      if(await detail.locator("[data-dividend-instrument], [data-unassigned-dividends]").count())throw Error("Invalid dividend detail retained evidence");
      await page.unroute(badDividend);
      await detail.getByRole("button",{name:"Načíst dividendy podle instrumentů",exact:true}).click();
      await detail.locator("[data-dividend-instrument]").first().waitFor({state:"visible"});
      const recoveredIds=await detail.locator("[data-dividend-instrument]").evaluateAll(nodes=>nodes.map(el=>el.getAttribute("data-dividend-instrument")));
      if(JSON.stringify(recoveredIds)!==JSON.stringify(allIds))throw Error("Dividend recovery changed identities");
      const ytd=income.getByRole("region",{name:"Meziroční porovnání investičních příjmů",exact:true});
      await ytd.getByRole("button",{name:"Načíst meziroční porovnání",exact:true}).click();
      const dividendYtd=ytd.locator('[data-income-ytd="dividend"]');
      await dividendYtd.waitFor({state:"visible"});
      const ytdText=await dividendYtd.innerText();
      if(!ytdText.includes("Kč"))throw Error("YTD dividend evidence missing");
      await ytd.getByRole("combobox",{name:"Poskytovatel meziročního porovnání",exact:true}).selectOption("manual");
      if(await dividendYtd.innerText()!==ytdText)throw Error("YTD provider filter mismatch");
      const calendar=income.getByRole("region",{name:"Historický dividendový kalendář",exact:true});
      const month=calendar.getByRole("combobox",{name:"Měsíc kalendáře",exact:true});
      const months=await month.locator("option").evaluateAll(nodes=>nodes.map(el=>el.value));
      await month.selectOption(months.at(-2));
      await calendar.getByRole("button",{name:"Načíst kalendář",exact:true}).click();
      const populated=calendar.locator('[data-income-calendar-day]:not([data-income-calendar-count="0"])').first();
      await populated.waitFor({state:"visible"});
      await populated.click();
      await calendar.locator("[data-income-calendar-dividend]").waitFor({state:"visible"});
      if(!(await calendar.locator("[data-income-calendar-dividend]").innerText()).includes("Kč"))throw Error("Calendar did not exercise recorded dividend");
      await month.selectOption(months.at(-1));
      await calendar.locator("[data-income-calendar-day]").first().waitFor({state:"detached"});
      await calendar.getByRole("button",{name:"Načíst kalendář",exact:true}).click();
      await calendar.locator("[data-income-calendar-day]").first().waitFor({state:"visible"});
      // A malformed successful API response must remove evidence, not silently
      // coerce a null amount to zero or retain the previous report.
      const badYtd="**/api/reports/income-ytd?*";
      await page.route(badYtd,async route=>{
        const upstream=await route.fetch(),body=await upstream.json();
        if(!upstream.ok()||!body.rows.length)throw Error("YTD fixture unavailable");
        body.rows[0].knownCzk=null;
        await route.fulfill({response:upstream,json:body});
      });
      await ytd.getByRole("button",{name:"Obnovit meziroční porovnání",exact:true}).click();
      await ytd.getByRole("alert").waitFor({state:"visible"});
      if(await dividendYtd.count())throw Error("Invalid YTD retained evidence");
      await page.unroute(badYtd);
      await ytd.getByRole("button",{name:"Načíst meziroční porovnání",exact:true}).click();
      await dividendYtd.waitFor({state:"visible"});
      const badCalendar="**/api/reports/income-calendar?*";
      await page.route(badCalendar,async route=>{
        const upstream=await route.fetch(),body=await upstream.json();
        if(!upstream.ok())throw Error("Calendar fixture unavailable");
        body.unassignedDates=[{provider:"trading212",bucket:"dividend",count:-1}];
        await route.fulfill({response:upstream,json:body});
      });
      await calendar.getByRole("button",{name:"Obnovit kalendář",exact:true}).click();
      await calendar.getByRole("alert").waitFor({state:"visible"});
      if(await calendar.locator("[data-income-calendar-day]").count())throw Error("Invalid calendar retained evidence");
      await page.unroute(badCalendar);
      await calendar.getByRole("button",{name:"Načíst kalendář",exact:true}).click();
      await calendar.locator("[data-income-calendar-day]").first().waitFor({state:"visible"});
      const fifo=page.getByRole("region",{name:"FIFO evidence obchodů",exact:true});
      await fifo.locator("[data-securities-reference]").waitFor({state:"visible"});
      const yearSelect=fifo.getByRole("combobox",{name:"Rok prodejů",exact:true});
      const selectedYear=await yearSelect.inputValue();
      if(await yearSelect.locator('option[value="2025"]').count()){
        await yearSelect.selectOption("2025");
        await fifo.locator('[data-securities-reference="2025"]').getByText("Zákon č. 586/1992 Sb., § 4",{exact:true}).waitFor({state:"visible"});
        await yearSelect.selectOption(selectedYear);
      }
      await fifo.getByRole("button",{name:"Načíst FIFO evidenci",exact:true}).click();
      const firstSale=fifo.locator("[data-fifo-sale]").first();
      await firstSale.waitFor({state:"visible"});
      await fifo.locator('[data-fifo-annual="proceeds"]').waitFor({state:"visible"});
      if(!(await fifo.locator('[data-fifo-annual="proceeds"]').innerText()).includes("Kč"))throw Error("FIFO annual recorded proceeds missing");
      await fifo.locator('[data-fifo-annual="net"]').waitFor({state:"visible"});
      if(await fifo.locator("[data-fifo-sale]").count()>20)throw Error("FIFO display cap exceeded");
      await firstSale.getByRole("button").click();
      await fifo.locator('[aria-label="Detail FIFO lotů"]').waitFor({state:"visible"});
      const gross=fifo.getByRole("region",{name:"Podklady pro hodnotový test",exact:true});
      await gross.getByRole("button",{name:"Načíst hrubou evidenci",exact:true}).click();
      await gross.locator("[data-gross-sale-coverage]").waitFor({state:"visible"});
      if(await gross.locator("[data-gross-currency]").count()!==0)throw Error("Synthetic raw-less sales must not invent gross values");
      await gross.locator("[data-gross-sale]").first().waitFor({state:"visible"});
      const distribution=fifo.getByRole("region",{name:"Dividendové daňové podklady",exact:true});
      await distribution.getByRole("button",{name:"Načíst dividendové podklady",exact:true}).click();
      const unknown=distribution.locator('[data-distribution-count="unknown"]');
      await unknown.waitFor({state:"visible"});
      if(Number(await unknown.innerText())<=0)throw Error("Raw-less dividends must remain unknown");
      if(await distribution.locator("[data-distribution-total]").count()!==0)throw Error("Raw-less dividends must not invent gross totals");
      await distribution.locator("[data-distribution-row]").first().waitFor({state:"visible"});
      const cryptoTax=fifo.getByRole("region",{name:"Kryptoměnové daňové podklady",exact:true});
      await cryptoTax.getByRole("button",{name:"Načíst kryptoměnovou evidenci",exact:true}).click();
      const cryptoCount=cryptoTax.locator('[data-crypto-tax-count="sales"]');
      await cryptoCount.waitFor({state:"visible"});
      if(await cryptoCount.innerText()!=="0")throw Error("Stock-only benchmark must not leak into crypto evidence");
      if(await cryptoTax.locator("[data-crypto-tax-net]").innerText()!=="Nedoloženo")throw Error("Empty crypto evidence must not imply zero gain");
      const exportHref=await fifo.locator("[data-tax-evidence-export]").getAttribute("href");
      const exported=await page.evaluate(async href=>{
        const response=await fetch(href);if(!response.ok)throw Error("Tax export request failed");
        const data=await response.json();
        return {kind:data.kind,year:data.year,disposition:response.headers.get("content-disposition"),sales:data.securities.sales.length,saleCount:data.securities.saleCount,
          gross:data.grossSales.details.length,grossCount:data.grossSales.saleCount,distribution:data.distributions.details.length,distributionCount:data.distributions.recordCount,
          crypto:data.crypto.sales.length,cryptoCount:data.crypto.saleCount,truncated:data.securities.truncated||data.grossSales.truncated||data.distributions.truncated||data.crypto.truncated||data.crypto.movementTruncated};
      },exportHref);
      if(exported.kind!=="financeos-tax-evidence"||exported.year!==Number(selectedYear)||!exported.disposition?.includes("attachment")||exported.truncated||
         exported.sales!==exported.saleCount||exported.gross!==exported.grossCount||exported.distribution!==exported.distributionCount||exported.crypto!==exported.cryptoCount||exported.sales===0)throw Error("Tax export incomplete");
      const cashAudit=page.getByRole("region",{name:"Audit částek Trading 212",exact:true});
      await cashAudit.getByRole("button",{name:"Načíst audit částek",exact:true}).click();
      await cashAudit.locator("[data-t212-cash-audit-count]").waitFor({state:"visible"});
      if(await cashAudit.locator('[data-t212-cash-status="wallet_match"]').innerText()!=="0")throw Error("Raw-less fixture must not imply wallet reconciliation");
      const krakenAudit=page.getByRole("region",{name:"Audit směn Kraken",exact:true});
      await krakenAudit.getByRole("button",{name:"Načíst audit směn",exact:true}).click();
      await krakenAudit.locator("[data-kraken-audit-count]").waitFor({state:"visible"});
      if(await krakenAudit.locator('[data-kraken-audit-status="matched"]').innerText()!=="0")throw Error("Missing ledger evidence must not imply matched trades");
      monthlyIncome=true;
      await page.goto(base+"/simulator",{waitUntil:"load"});
      const passive=page.getByRole("region",{name:"Model pasivních příjmů",exact:true});
      const yieldInput=passive.getByRole("spinbutton",{name:"Předpokládaný roční peněžní výnos (%)",exact:true});
      await yieldInput.waitFor({state:"visible"});
      await yieldInput.fill("3");
      const monthly=passive.locator('[data-passive-income="monthly"]');
      await monthly.waitFor({state:"visible"});
      const amount=await monthly.innerText();
      if(!amount.includes("Kč")||Number(amount.replace(/[^0-9,.-]/g,"").replace(",","."))<=0)throw Error("Passive income positive scenario missing: "+amount);
      await yieldInput.fill("0");
      await page.waitForFunction(()=>{const value=document.querySelector('[data-passive-income="monthly"]')?.textContent??"";return value.includes("Kč")&&Number(value.replace(/[^0-9,.-]/g,"").replace(",","."))===0;});
      await yieldInput.fill("");
      await monthly.waitFor({state:"detached"});
    }
    const localPortfolioReturn=workspaceCheck&&profileName==="small"?await checkLocalPortfolioReturn(page,base,fixtureFile):null;
    const accounting=workspaceCheck?await checkAccountingParity(page,base,fixtureFile,profileName==="small"):null;
    const workspace=workspaceCheck?await checkDashboardWorkspace(page,base):null;
    const investments=workspaceCheck?await checkInvestmentWorkspace(page,base):null;
    const planning=workspaceCheck?await checkPlanningBackup(page,base,profileName==="small"):null;
    const localAnalyst=workspaceCheck?await checkLocalAnalyst(page,base,fixtureFile):null;
    const riskWorkers=workspaceCheck&&profileName==="small"?await checkRiskWorkers(page,base):null;
    const xrayExpiry=workspaceCheck&&profileName==="small"?await checkXRayExpiry(browser,base):null;
    const transactionForms=workspaceCheck&&profileName==="small"?await checkTransactionForms(page,base):null;
    const performancePresentation=workspaceCheck&&profileName==="small"?await checkPerformancePresentation(page,base,fixtureFile):null;
    const historicalPriceImport=workspaceCheck&&profileName==="small"?await checkHistoricalPriceImport(page,base,fixtureFile):null;
    if(errors.length)throw Error("Browser page errors: "+errors.join("; "));
    return {navigation:nav,loadActionMs:actionStart-start,metricSwitchActionMs:metricSwitchMs,
      pointerActionMs,xirrNumeric:true,xirrPct,keyboardTooltip:true,pointerTooltip:true,...historyEvidence,historyMobileTables,timeMachine,monthlyIncome,accounting,workspace,investments,planning,localAnalyst,riskWorkers,xrayExpiry,transactionForms,historicalPriceImport,performancePresentation,localPortfolioReturn};
  }finally{await browser.close();}
}
