import assert from "node:assert/strict";

export async function checkDashboardWorkspace(page,base){
  await page.setViewportSize({width:1600,height:1000});
  const response=await page.goto(base+"/",{waitUntil:"load",timeout:60000});
  if(!response?.ok())throw Error("Dashboard navigation failed");
  const shell=page.locator("[data-workspace-density]");
  const density=page.getByRole("button",{name:"Kompaktní rozložení",exact:true});
  const grid=page.locator("[data-dashboard-columns]");
  const panel=id=>grid.locator('[data-dashboard-panel="'+id+'"]');
  const order=()=>grid.locator("[data-dashboard-panel]").evaluateAll(nodes=>nodes.map(n=>n.getAttribute("data-dashboard-panel")));
  const waitDensity=value=>page.waitForFunction(v=>document.querySelector("[data-workspace-density]")?.getAttribute("data-workspace-density")===v,value,{timeout:10000});
  await grid.waitFor({state:"visible"});
  assert.deepEqual(await order(),["history","accounts","allocation","activity"]);
  await density.click();
  await waitDensity("compact");
  const stat=page.locator(".finance-dashboard .finance-stat").first();
  assert.equal(await stat.evaluate(el=>getComputedStyle(el).minHeight),"108px");
  const contributions=panel("history").getByRole("button",{name:"Čisté vklady",exact:true});
  await contributions.click();
  await page.waitForFunction(()=>[...document.querySelectorAll('[data-dashboard-panel="history"] button')]
    .some(el=>el.textContent.trim()==="Čisté vklady"&&el.getAttribute("aria-pressed")==="true"));
  const chart=panel("history").locator("[data-finance-expandable-chart]");
  const expand=chart.getByRole("button",{name:"Zvětšit graf: Vývoj portfolia",exact:true});
  const exit=chart.getByRole("button",{name:"Ukončit celoobrazovkový graf: Vývoj portfolia",exact:true});
  const period=chart.getByRole("button",{name:"3M",exact:true});
  await period.click();
  const ordinaryHeight=await chart.locator('svg[role="img"]').evaluate(el=>el.getBoundingClientRect().height);
  await expand.click();
  await page.waitForFunction(()=>document.fullscreenElement?.hasAttribute("data-finance-expandable-chart"));
  await exit.waitFor({state:"visible"});
  assert.equal(await contributions.getAttribute("aria-pressed"),"true");
  assert.equal(await period.getAttribute("aria-pressed"),"true");
  assert.ok(await chart.locator('svg[role="img"]').evaluate(el=>el.getBoundingClientRect().height)>ordinaryHeight);
  await exit.click();
  await page.waitForFunction(()=>document.fullscreenElement===null);
  assert.equal(await contributions.getAttribute("aria-pressed"),"true");
  assert.equal(await period.getAttribute("aria-pressed"),"true");
  await expand.click();
  await page.waitForFunction(()=>document.fullscreenElement!==null);
  await page.evaluate(()=>{
    const key="financeos.workspace.mask.v1";
    localStorage.setItem(key,"on");
    window.dispatchEvent(new StorageEvent("storage",{key,newValue:"on"}));
  });
  await page.waitForFunction(()=>document.fullscreenElement===null);
  await page.getByRole("button",{name:"Vypnout maskování",exact:true}).click();
  await expand.waitFor({state:"visible"});
  await page.getByRole("button",{name:"Přizpůsobit přehled",exact:true}).click();
  await page.getByRole("button",{name:"Posunout nahoru: Účty",exact:true}).click();
  await page.waitForFunction(()=>document.querySelector("[data-dashboard-panel]")?.getAttribute("data-dashboard-panel")==="accounts");
  assert.deepEqual(await order(),["accounts","history","allocation","activity"]);
  await page.getByRole("button",{name:"3 sloupce",exact:true}).click();
  await page.waitForFunction(()=>document.querySelector("[data-dashboard-columns]")?.getAttribute("data-dashboard-columns")==="3");
  assert.equal(await contributions.getAttribute("aria-pressed"),"true","Visible chart must not remount on reorder or resize");
  assert.equal(await panel("history").evaluate(el=>getComputedStyle(el).gridColumnEnd),"span 8");
  await page.getByRole("checkbox",{name:"Poslední aktivita",exact:true}).uncheck();
  await panel("activity").waitFor({state:"detached"});
  await page.reload({waitUntil:"load"});
  await waitDensity("compact");
  await page.waitForFunction(()=>document.querySelector("[data-dashboard-columns]")?.getAttribute("data-dashboard-columns")==="3");
  assert.deepEqual(await order(),["accounts","history","allocation"]);
  assert.equal(await shell.getAttribute("data-workspace-density"),"compact");
  await page.setViewportSize({width:390,height:844});
  await density.waitFor({state:"hidden"});
  await page.waitForFunction(()=>{
    const grid=document.querySelector("[data-dashboard-columns]");
    return grid&&getComputedStyle(grid).gridTemplateColumns.split(" ").length===1;
  });
  const mobileFits=await grid.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    return [...el.querySelectorAll("[data-dashboard-panel]")].every(panel=>{
      const p=panel.getBoundingClientRect();
      return p.left>=rect.left-1&&p.right<=rect.right+1;
    });
  });
  assert.equal(mobileFits,true,"Panel grid should fit on mobile");
  await page.getByRole("button",{name:"Přizpůsobit přehled",exact:true}).click();
  await page.getByRole("button",{name:"Obnovit výchozí rozložení",exact:true}).click();
  await panel("activity").waitFor({state:"visible"});
  assert.deepEqual(await order(),["history","accounts","allocation","activity"]);
  await page.setViewportSize({width:1600,height:1000});
  await density.click();
  await waitDensity("comfortable");
  const mask=page.getByRole("button",{name:"Maskování přehledu",exact:true});
  await mask.click();
  const notice=page.locator("[data-finance-mask-notice]");
  await notice.waitFor({state:"visible"});
  await page.locator(".finance-dashboard .finance-stat-value").first().waitFor({state:"hidden"});
  await page.locator(".finance-dashboard [data-finance-masked-placeholder]").first().waitFor({state:"visible"});
  await grid.waitFor({state:"hidden"});
  await page.getByRole("navigation",{name:"Rychlé odkazy"}).waitFor({state:"visible"});
  await page.reload({waitUntil:"load"});
  await notice.waitFor({state:"visible"});
  await grid.waitFor({state:"hidden"});
  await page.getByRole("navigation",{name:"Rychlé odkazy"}).getByRole("link",{name:/Výkonnost/}).click();
  await page.waitForURL(base+"/performance");
  await page.locator("#main-content > main").waitFor({state:"hidden"});
  await notice.getByRole("button",{name:"Vypnout maskování"}).click();
  await page.locator("#main-content > main").waitFor({state:"visible"});
  await page.goto(base+"/",{waitUntil:"load"});
  await grid.waitFor({state:"visible"});
  const privacy=page.getByRole("button",{name:"Zakrytí pracovní plochy",exact:true});
  const reveal=page.getByRole("button",{name:"Odkrýt pracovní plochu",exact:true});
  await privacy.click();
  await reveal.waitFor({state:"visible"});
  await shell.waitFor({state:"hidden"});
  await page.reload({waitUntil:"load"});
  await reveal.waitFor({state:"visible"});
  await shell.waitFor({state:"hidden"});
  await page.goto(base+"/transactions",{waitUntil:"load"});
  await reveal.waitFor({state:"visible"});
  await shell.waitFor({state:"hidden"});
  await page.setViewportSize({width:390,height:844});
  await reveal.waitFor({state:"visible"});
  await reveal.click();
  await shell.waitFor({state:"visible"});
  await page.setViewportSize({width:1600,height:1000});
  await page.goto(base+"/settings",{waitUntil:"load"});
  const themes=page.getByRole("group",{name:"Barevný motiv"});
  async function checkStatPresentation(){
    const states=await page.locator(".finance-dashboard .finance-stat").evaluateAll(cards=>cards.map(card=>({state:card.getAttribute("data-stat-state"),value:card.querySelector(".finance-stat-value")?.textContent,iconColor:getComputedStyle(card.querySelector(".finance-stat-icon")).color,expectedColor:getComputedStyle(card).getPropertyValue(card.getAttribute("data-stat-state")==="positive"?"--accent":card.getAttribute("data-stat-state")==="negative"?"--danger":"--muted").trim()})));
    assert.ok(states.length>=4);
    for(const card of states){
      assert.ok(["neutral","positive","negative","unavailable"].includes(card.state));
      if(card.value==="—")assert.equal(card.state,"unavailable");
      const color=await page.evaluate(value=>{const el=document.createElement("span");el.style.color=value;document.body.append(el);const color=getComputedStyle(el).color;el.remove();return color;},card.expectedColor);
      assert.equal(card.iconColor,color);
    }
    assert.ok(states.some(card=>card.state==="neutral"));
  }
  await themes.getByRole("button",{name:"OLED",exact:true}).click();
  await page.waitForFunction(()=>document.documentElement.getAttribute("data-finance-theme")==="oled");
  await page.goto(base+"/",{waitUntil:"load"});
  await page.waitForFunction(()=>document.documentElement.getAttribute("data-finance-theme")==="oled");
  assert.equal(await page.locator("body").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(0, 0, 0)");
  assert.equal(await page.locator(".finance-stat:not([data-featured=true])").first().evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(12, 12, 13)");
  await checkStatPresentation();
  await page.reload({waitUntil:"load"});
  await page.waitForFunction(()=>document.documentElement.getAttribute("data-finance-theme")==="oled");
  await page.goto(base+"/settings",{waitUntil:"load"});
  await themes.getByRole("button",{name:"Světlý náhled",exact:true}).click();
  await page.waitForFunction(()=>document.documentElement.getAttribute("data-finance-theme")==="light-preview");
  await page.goto(base+"/",{waitUntil:"load"});
  const overview=page.locator(".finance-dashboard");
  assert.equal(await overview.evaluate(el=>getComputedStyle(el).color),"rgb(23, 35, 53)");
  assert.equal(await overview.locator(".finance-stat:not([data-featured=true])").first().evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(255, 255, 255)");
  await checkStatPresentation();
  // Use a temporary style probe, not a financial operation or production control.
  const colors=await overview.evaluate(el=>{const button=document.createElement("button");button.className="finance-action finance-action-primary";el.append(button);const style=getComputedStyle(button);const result={background:style.backgroundColor,foreground:style.color};button.remove();return result;});
  assert.deepEqual(colors,{background:"rgb(8, 115, 79)",foreground:"rgb(255, 255, 255)"});
  assert.equal(await panel("history").evaluate(el=>getComputedStyle(el).color),"rgb(242, 247, 253)");
  await page.reload({waitUntil:"load"});
  await page.waitForFunction(()=>document.documentElement.getAttribute("data-finance-theme")==="light-preview");
  await page.goto(base+"/investments",{waitUntil:"load"});
  // Next can stream the loading skeleton and completed page concurrently.
  // Wait for the actual investment page rather than selecting any <main>.
  const investmentsPage=page.locator("main[data-finance-mask-investments]");
  await investmentsPage.waitFor({state:"visible"});
  await page.locator('main[aria-busy="true"]').waitFor({state:"detached"});
  assert.equal(await investmentsPage.evaluate(el=>getComputedStyle(el).color),"rgb(242, 247, 253)");
  await page.goto(base+"/settings",{waitUntil:"load"});
  await themes.getByRole("button",{name:"Studio",exact:true}).click();
  await page.waitForFunction(()=>document.documentElement.getAttribute("data-finance-theme")==="studio");
  const sidebar=page.locator("aside.finance-sidebar");
  const favorites=sidebar.getByRole("region",{name:"Oblíbené stránky"});
  await sidebar.getByRole("button",{name:"Přidat do oblíbených: Investice",exact:true}).click();
  await sidebar.getByRole("button",{name:"Přidat do oblíbených: Historie",exact:true}).click();
  await favorites.getByRole("link",{name:"Historie",exact:true}).waitFor({state:"visible"});
  assert.deepEqual(await favorites.locator("a").evaluateAll(nodes=>nodes.map(el=>el.getAttribute("href"))),["/investments","/history"]);
  await favorites.getByRole("button",{name:"Pořadí",exact:true}).click();
  await favorites.getByRole("button",{name:"Posunout oblíbenou nahoru: Historie",exact:true}).click();
  assert.deepEqual(await favorites.locator("a").evaluateAll(nodes=>nodes.map(el=>el.getAttribute("href"))),["/history","/investments"]);
  await favorites.getByRole("button",{name:"Hotovo",exact:true}).click();
  await page.reload({waitUntil:"load"});
  await favorites.getByRole("link",{name:"Historie",exact:true}).waitFor({state:"visible"});
  assert.deepEqual(await favorites.locator("a").evaluateAll(nodes=>nodes.map(el=>el.getAttribute("href"))),["/history","/investments"]);
  // Test physical digit events, including Czech layouts where event.key differs.
  const key=slot=>page.evaluate(n=>document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{code:"Digit"+n,key:"!",altKey:true,shiftKey:true,bubbles:true,cancelable:true})),slot);
  await page.locator("#main-content").focus();
  await key(1);
  await page.waitForURL(base+"/history");
  await page.evaluate(()=>{
    const input=document.createElement("input");input.id="shortcut-test-input";document.querySelector("#main-content").append(input);input.focus();
  });
  await key(2);
  assert.equal(new URL(page.url()).pathname,"/history");
  await page.locator("#shortcut-test-input").evaluate(el=>el.remove());
  await page.locator("#main-content").focus();
  await page.getByRole("button",{name:"Maskování přehledu",exact:true}).click();
  await page.locator("#main-content").focus();
  await key(2);
  assert.equal(new URL(page.url()).pathname,"/history");
  await page.getByRole("button",{name:"Vypnout maskování",exact:true}).click();
  await page.locator("#main-content").focus();
  await key(2);
  await page.waitForURL(base+"/investments");
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button",{name:"Otevřít navigaci",exact:true}).click();
  const mobile=page.getByRole("dialog",{name:"Navigace FinanceOS"});
  const mobileFavorites=mobile.getByRole("region",{name:"Oblíbené stránky"});
  await mobileFavorites.getByRole("link",{name:"Historie",exact:true}).waitFor({state:"visible"});
  await mobile.getByRole("button",{name:"Odebrat z oblíbených: Historie",exact:true}).click();
  await mobileFavorites.getByRole("link",{name:"Historie",exact:true}).waitFor({state:"detached"});
  await mobileFavorites.getByRole("link",{name:"Investice",exact:true}).click();
  await mobile.waitFor({state:"detached"});
  await page.setViewportSize({width:1600,height:1000});
  await sidebar.getByRole("button",{name:"Odebrat z oblíbených: Investice",exact:true}).click();
  await favorites.getByRole("link",{name:"Investice",exact:true}).waitFor({state:"detached"});
  // Verify long labels and all essential controls on narrow windows.
  await page.goto(base+"/cash-flow",{waitUntil:"load"});
  const topbar=page.locator(".finance-topbar");
  const label=topbar.locator("[data-current-page-label]");
  await label.waitFor({state:"visible"});
  assert.equal(await label.innerText(),"Peněžní toky");
  for(const width of [320,390,768,1024,1440]){
    await page.setViewportSize({width,height:900});
    const geometry=await topbar.evaluate(el=>{
      const p=el.getBoundingClientRect(),label=el.querySelector("[data-current-page-label]"),r=label.getBoundingClientRect();
      const actions=[...el.querySelectorAll("[data-topbar-actions] > *")].filter(node=>node.getClientRects().length);
      return {titleFits:label.scrollWidth<=label.clientWidth+1&&label.scrollHeight<=label.clientHeight+1&&r.left>=p.left&&r.right<=p.right+1&&r.top>=p.top&&r.bottom<=p.bottom+1,actionsFit:actions.every(node=>{const a=node.getBoundingClientRect();return a.left>=r.right-1&&a.right<=p.right+1&&a.top>=p.top&&a.bottom<=p.bottom+1;})};
    });
    assert.deepEqual(geometry,{titleFits:true,actionsFit:true},"Header geometry at "+width);
    for(const name of ["Maskování přehledu","Zakrytí pracovní plochy","Hledat stránku"])await topbar.getByRole("button",{name,exact:true}).waitFor({state:"visible"});
    await topbar.getByRole("link",{name:"Propojení",exact:true}).waitFor({state:"visible"});
  }
  await page.setViewportSize({width:1600,height:1000});
  const savedScenarioSafety = await checkSavedScenarioPersistence(page, base);
  const cashFlowCsvDates = await checkCashFlowCsvDates(page, base);
  const xrayManualStorage = await checkXRayManualStorage(page, base);
  const mintosHistoryDeclaration = await checkMintosHistoryDeclaration(page, base);
  return {savedScenarioSafety,cashFlowCsvDates,xrayManualStorage,mintosHistoryDeclaration,responsiveTopbar:true,favoriteReorder:true,favoriteShortcuts:true,favoriteNavigation:true,fullscreenChart:true,fullscreenPrivacyExit:true,lightDashboardPreview:true,themePersistence:true,densityToggle:true,preferencesPersist:true,stableChartState:true,mobileSingleColumn:true,reset:true,privacyCurtain:true,maskedOverview:true};
}

async function checkSavedScenarioPersistence(page, base) {
  const keys = ["financeos-simulator-scenarios-v3", "financeos-financial-simulator-v2", "financeos-financial-simulator-v1"];
  await page.goto(base + "/simulator", { waitUntil: "load" });
  const original = await page.evaluate(names => names.map(key => [key, localStorage.getItem(key)]), keys);
  let other;
  try {
    await page.evaluate(names => names.forEach(key => localStorage.removeItem(key)), keys);
    await page.reload({ waitUntil: "load" });
    const library = page.getByRole("region", { name: "Knihovna finančních scénářů", exact: true });
    const save = library.getByRole("button", { name: "+ Uložit aktuální jako novou variantu", exact: true });
    await page.waitForFunction(() => {
      const section = document.querySelector('[aria-labelledby="scenario-library-heading"]');
      return section && [...section.querySelectorAll("button")].some(button =>
        button.textContent.includes("Uložit aktuální") && !button.disabled);
    });
    await library.locator("#scenario-new-name").fill("Audit původní scénář");
    await save.click();
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key) || "{}").records?.length === 1, keys[0]);
    const saved = await page.evaluate(key => localStorage.getItem(key), keys[0]);
    await page.evaluate(key => localStorage.setItem(key, "{damaged"), keys[0]);
    await page.reload({ waitUntil: "load" });
    await library.getByRole("alert").waitFor({ state: "visible" });
    assert.equal(await save.isDisabled(), true, "Corrupt scenario data must disable ordinary saves");
    assert.equal(await page.evaluate(key => localStorage.getItem(key), keys[0]), "{damaged");

    // A real second tab triggers the browser's native storage event.
    other = await page.context().newPage();
    await other.goto(base + "/api/health", { waitUntil: "load" });
    const newer = JSON.parse(saved);
    newer.records.push({ ...newer.records[0], id: "external-audit-scenario", name: "Audit z jiné karty" });
    await other.evaluate(({ key, value }) => localStorage.setItem(key, value),
      { key: keys[0], value: JSON.stringify(newer) });
    await library.getByText("Audit z jiné karty", { exact: true }).waitFor({ state: "visible" });
    assert.equal(await save.isEnabled(), true);
    await library.locator("#scenario-new-name").fill("Audit třetí scénář");
    await save.click();
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key) || "{}").records?.length === 3, keys[0]);
    const names = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).records.map(row => row.name), keys[0]);
    assert.deepEqual(names, ["Audit původní scénář", "Audit z jiné karty", "Audit třetí scénář"]);
    return { corruptStorageBlocked: true, nativeCrossTabUpdates: true, savedScenariosPreserved: true };
  } finally {
    if (other) await other.close();
    await page.evaluate(entries => {
      for (const [key, value] of entries) {
        if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
      }
      window.dispatchEvent(new Event("financeos:simulator-scenarios"));
    }, original);
  }
}

async function checkCashFlowCsvDates(page, base) {
  const requests = [];
  const handler = async route => {
    const data = route.request().postDataJSON();
    requests.push(data);
    await route.fulfill({ status: data.legacyMatchAction ? 200 : 409, contentType: "application/json",
      body: JSON.stringify(data.legacyMatchAction
        ? { ok: true, result: { imported: data.rows.length, skipped: 0 } }
        : { error: "Legacy source required", code: "CASHFLOW_LEGACY_SOURCE_REQUIRED", legacyMatches: 1 }) });
  };
  await page.route("**/api/import/cashflow", handler);
  try {
    await page.goto(base + "/cash-flow", { waitUntil: "load" });
    const importer = page.locator("article").filter({
      has: page.getByRole("heading", { name: "Import historie peněžních toků", exact: true }),
    });
    await importer.locator('input[type="file"]').setInputFiles({
      name: "audit-czech-dates.csv", mimeType: "text/csv",
      buffer: Buffer.from("date,amount,currency\n1.2.2026,100,CZK\n31.12.2026,-50,CZK\n31.2.2026,10,CZK\n"),
    });
    await importer.getByText(/Zvolené pořadí opravuje automatické čtení/).waitFor({ state: "visible" });
    assert.equal(await importer.getByRole("button", { name: "Importovat peněžní toky", exact: true }).isDisabled(), true);
    await importer.getByLabel("Účet / zdroj importu", { exact: true }).fill("Fio – osobní CZK");
    page.once("dialog", dialog => { assert.match(dialog.message(), /neplatné datum/); void dialog.accept(); });
    await importer.getByRole("button", { name: "Importovat peněžní toky", exact: true }).click();
    await importer.getByRole("button", { name: "Patří ke stejnému účtu – přiřadit bez duplicit", exact: true }).click();
    await importer.getByText("Importováno 2 řádků.", { exact: true }).waitFor({ state: "visible" });
    assert.equal(requests.length, 2);
    assert.equal(requests[0].importSource, "Fio – osobní CZK");
    assert.equal(requests[0].legacyMatchAction, undefined);
    assert.deepEqual(requests[1], { ...requests[0], legacyMatchAction: "adopt" });
    assert.equal(requests[0].rows[0].sourceLabel, "Bank CSV");
    assert.equal(requests[0].rows.length, 2);
    assert.equal(requests[0].rows[0].occurredAt.slice(0, 10), "2026-02-01");
    assert.equal(requests[0].rows[1].occurredAt.slice(0, 10), "2026-12-31");
    assert.equal(requests[0].rows[0].amount, 100);
    page.once("dialog", dialog => { assert.match(dialog.message(), /neplatné datum/); void dialog.accept(); });
    await importer.getByRole("button", { name: "Importovat peněžní toky", exact: true }).click();
    const adopt = importer.getByRole("button", { name: "Patří ke stejnému účtu – přiřadit bez duplicit", exact: true });
    await adopt.waitFor({ state: "visible" });
    await importer.getByLabel("Účet / zdroj importu", { exact: true }).fill("Fio – společný CZK");
    await adopt.waitFor({ state: "detached" });
    page.once("dialog", dialog => { assert.match(dialog.message(), /neplatné datum/); void dialog.accept(); });
    await importer.getByRole("button", { name: "Importovat peněžní toky", exact: true }).click();
    await importer.getByRole("button", { name: "Patří k jinému účtu – zachovat a vytvořit samostatně", exact: true }).click();
    await importer.getByText("Importováno 2 řádků.", { exact: true }).waitFor({ state: "visible" });
    assert.equal(requests.length, 5);
    assert.equal(requests[3].importSource, "Fio – společný CZK");
    assert.equal(requests[3].legacyMatchAction, undefined);
    assert.deepEqual(requests[4], { ...requests[3], legacyMatchAction: "keep" });
    return { explicitCzechOrder: true, impossibleDateOmitted: true, requestPreviewVerified: true,
      distinctImportSourceRequired: true, legacyAdoptionExplicit: true, legacyKeepExplicit: true, changedFormClearsLegacyChoice: true };
  } finally {
    await page.unroute("**/api/import/cashflow", handler);
  }
}

async function checkXRayManualStorage(page, base) {
  const blockAutomaticRows = route => route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ rows: [], funds: [], unsupported: [], ok: 0, supportedTotal: 0, refreshedAt: new Date().toISOString() }) });
  const blockProviderRefresh = route => route.request().method() === "GET" ? route.continue()
    : route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "Fixture synchronization disabled." }) });
  await page.route("**/api/xray/auto**", blockAutomaticRows);
  await page.route("**/api/xray/live", blockProviderRefresh);
  let original;
  const mutate = async (mode, value) => page.evaluate(async ({ mode, value }) => {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open("financeos-xray", 1);
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains("imports")) open.result.createObjectStore("imports");
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("imports", mode === "read" ? "readonly" : "readwrite");
        const store = tx.objectStore("imports");
        let result;
        if (mode === "read") {
          const request = store.get("issuer-holdings-v1");
          request.onsuccess = () => { result = { present: request.result !== undefined, value: request.result ?? null }; };
          request.onerror = () => reject(request.error);
        } else if (mode === "delete") store.delete("issuer-holdings-v1");
        else store.put(value, "issuer-holdings-v1");
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, { mode, value });
  try {
    original = await mutate("read", null);
    await mutate("write", { malformed: true });
    await page.goto(base + "/xray", { waitUntil: "load" });
    const retry = page.getByRole("button", { name: "Znovu načíst uložené podklady", exact: true });
    await retry.waitFor({ state: "visible" });
    const input = page.getByLabel("Importovat složení ETF z CSV", { exact: true });
    assert.equal(await input.isDisabled(), true);
    assert.deepEqual((await mutate("read", null)).value, { malformed: true });
    // Repair only the disposable browser fixture, then exercise the real retry.
    await mutate("write", []);
    await retry.click();
    await retry.waitFor({ state: "detached" });
    assert.equal(await input.isEnabled(), true);
    const riskLimitStorage = await checkXRayLimitStorage(page);
    return { malformedIndexedDbPreserved: true, manualWritesBlocked: true, explicitReloadRecovers: true, riskLimitStorage };
  } finally {
    if (original) await mutate(original.present ? "write" : "delete", original.value);
    await page.unroute("**/api/xray/auto**", blockAutomaticRows);
    await page.unroute("**/api/xray/live", blockProviderRefresh);
  }
}


async function checkMintosHistoryDeclaration(page,base) {
  const requests=[];
  const handler=async route=>{
    const data=route.request().postDataJSON();
    requests.push(data);
    await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({
      ok:true,result:{imported:data.rows.length,derived:{activeAssets:1,lifetimeComplete:data.historyCoverage==="complete-from-inception"}},
    })});
  };
  await page.route("**/api/import/mintos",handler);
  try{
    await page.goto(base+"/connections",{waitUntil:"load"});
    const importer=page.locator("article").filter({has:page.getByRole("heading",{name:"Mintos",exact:true})});
    const csv="Date,ID transakce:,Detaily,Obrat,Balance,Měna,Typ platby\n"+
      "2026-01-02T12:00:00Z,a,Deposit,500,500,EUR,Vklad\n"+
      "2026-01-03T12:00:00Z,b,IE00B0000000,-400,100,EUR,Investice\n";
    await importer.locator('input[type="file"]').setInputFiles({name:"mintos-full-fixture.csv",mimeType:"text/csv",buffer:Buffer.from(csv)});
    const declaration=importer.getByRole("checkbox",{name:"Potvrzuji, že výpisy obsahují celou historii od založení účtu včetně všech investic.",exact:true});
    await declaration.waitFor({state:"visible"});
    assert.equal(await declaration.isChecked(),false);
    assert.match(await importer.locator("[data-mintos-history-range]").innerText(),/2\.\s*1\.\s*2026.*3\.\s*1\.\s*2026/);
    const total=importer.locator('input[name="currentValue"]');
    assert.equal(await total.getAttribute("required"),"");
    await total.fill("1000");
    await importer.getByRole("button",{name:"Importovat Mintos",exact:true}).click();
    await importer.getByText(/Hotovo · 2 transakcí/).waitFor({state:"visible"});
    assert.equal(requests.length,1);
    assert.equal(requests[0].historyCoverage,"partial");
    assert.equal(requests[0].currentValue,1000);
    await declaration.check();
    await total.fill("");
    assert.equal(await total.getAttribute("required"),null);
    await importer.getByRole("button",{name:"Importovat Mintos",exact:true}).click();
    await importer.getByText(/deklarovaná úplná historie s ověřenou návazností/).waitFor({state:"visible"});
    assert.equal(requests.length,2);
    assert.equal(requests[1].historyCoverage,"complete-from-inception");
    assert.equal(requests[1].currentValue,null);
    await importer.locator('input[type="file"]').setInputFiles({name:"mintos-another-period.csv",mimeType:"text/csv",buffer:Buffer.from(csv)});
    await page.waitForFunction(()=>[...document.querySelectorAll("article")].find(el=>el.querySelector("h2")?.textContent==="Mintos")?.textContent.includes("mintos-another-period.csv"));
    assert.equal(await declaration.isChecked(),false);
    assert.equal(await total.getAttribute("required"),"");
    return {partialByDefault:true,completeHistoryExplicit:true,statementRangeVisible:true,newFilesResetDeclaration:true};
  }finally{await page.unroute("**/api/import/mintos",handler);}
}


async function checkXRayLimitStorage(page) {
  const cases=[
    {key:"financeos.xray.isin-limits.v1",selector:"[data-xray-lookthrough-limits]",retry:"Znovu načíst X-Ray limity",raw:"{damaged"},
    {key:"financeos.xray.sector-limits.v1",selector:"[data-xray-sector-limits]",retry:"Znovu načíst sektorové limity",raw:'{"rules":[]}'},
    {key:"financeos.xray.location-limits.v1",selector:"[data-xray-location-limits]",retry:"Znovu načíst geografické limity",raw:'[{"location":"United States","maxWeightPct":150}]'},
  ];
  const original=await page.evaluate(items=>items.map(({key})=>[key,localStorage.getItem(key)]),cases);
  try{
    await page.evaluate(items=>items.forEach(({key,raw})=>localStorage.setItem(key,raw)),cases);
    await page.reload({waitUntil:"load"});
    for(const entry of cases){
      const section=page.locator(entry.selector);
      await section.getByRole("alert").waitFor({state:"visible"});
      assert.match(await section.getByRole("alert").innerText(),/Původní data zůstala zachována/);
      assert.equal(await section.locator("form").count(),0);
      assert.equal(await page.evaluate(key=>localStorage.getItem(key),entry.key),entry.raw);
    }
    // Same-tab repair has no storage event: each editor must really reload on retry.
    await page.evaluate(items=>items.forEach(({key})=>localStorage.setItem(key,"[]")),cases);
    for(const entry of cases){
      const section=page.locator(entry.selector);
      await section.getByRole("button",{name:entry.retry,exact:true}).click();
      await section.locator("form").waitFor({state:"visible"});
      assert.equal(await section.getByRole("alert").count(),0);
    }
    const sectors=page.locator(cases[1].selector);
    await sectors.getByLabel("Sektor pro limit",{exact:true}).selectOption("Energy");
    await sectors.getByLabel("Maximální sektorová váha",{exact:true}).fill("20");
    await sectors.getByRole("button",{name:"Uložit sektorový limit",exact:true}).click();
    await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||"[]")[0]?.maxWeightPct===20,cases[1].key);
    await sectors.getByLabel("Sektor pro limit",{exact:true}).selectOption("Energy");
    await sectors.getByLabel("Maximální sektorová váha",{exact:true}).fill("25");
    // Corruption between render and click must also be caught by the storage writer.
    await page.evaluate(({key,raw})=>localStorage.setItem(key,raw),cases[1]);
    await sectors.getByRole("button",{name:"Uložit sektorový limit",exact:true}).click();
    await sectors.getByRole("alert").waitFor({state:"visible"});
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),cases[1].key),cases[1].raw);
    return {threeCorruptStoresPreserved:true,ordinaryEditorsBlocked:true,explicitRetryRecovers:true,validatedWrite:true,lateCorruptionBlocked:true};
  }finally{
    await page.evaluate(entries=>{
      for(const [key,value] of entries){
        if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value);
      }
      for(const name of ["financeos:xray-isin-limits","financeos:xray-sector-limits","financeos:xray-location-limits"])
        window.dispatchEvent(new Event(name));
    },original);
  }
}
