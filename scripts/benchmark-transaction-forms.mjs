import assert from "node:assert/strict";

/** Navigation-only mobile form regression: never submits a manual entry. */
export async function checkTransactionForms(page,base){
 const viewport=page.viewportSize();
 try{
  await page.setViewportSize({width:390,height:844});
  const response=await page.goto(base+"/transactions",{waitUntil:"load",timeout:60000});
  assert.ok(response?.ok());
  const form=page.getByRole("form",{name:"Filtry transakcí",exact:true});
  await form.waitFor({state:"visible"});
  for(const name of ["Platforma","Typ transakce","Peněžní tok","Řazení"])assert.equal(await form.getByRole("combobox",{name,exact:true}).count(),1);
  assert.equal(await form.locator("[data-active-transaction-filters]").innerText(),"Aktivní filtry: 0");
  await form.getByRole("textbox",{name:"Hledat",exact:true}).fill("bench");
  await form.getByLabel("Datum od",{exact:true}).fill("2000-01-01");
  await form.getByRole("combobox",{name:"Řazení",exact:true}).selectOption("oldest");
  await Promise.all([page.waitForURL(url=>url.pathname==="/transactions"&&url.searchParams.get("q")==="bench"&&url.searchParams.get("sort")==="oldest"),form.getByRole("button",{name:"Použít filtry",exact:true}).click()]);
  await form.locator("[data-active-transaction-filters]").getByText("Aktivní filtry: 2 · vlastní řazení",{exact:true}).waitFor({state:"visible"});
  assert.equal(await form.getByLabel("Datum od",{exact:true}).inputValue(),"2000-01-01");
  await page.reload({waitUntil:"load"});
  assert.equal(await form.getByRole("textbox",{name:"Hledat",exact:true}).inputValue(),"bench");
  assert.equal(await form.getByRole("combobox",{name:"Řazení",exact:true}).inputValue(),"oldest");
  await Promise.all([page.waitForURL(base+"/transactions"),form.getByRole("link",{name:"Vymazat filtry",exact:true}).click()]);
  await form.locator("[data-active-transaction-filters]").getByText("Aktivní filtry: 0",{exact:true}).waitFor({state:"visible"});
  await page.getByRole("button",{name:"+ Přidat ruční transakci",exact:true}).click();
  const manual=page.getByRole("form",{name:"Nová ruční transakce",exact:true});
  await manual.waitFor({state:"visible"});
  await manual.getByRole("combobox",{name:"Typ pohybu",exact:true}).selectOption("expense");
  assert.equal(await manual.getByLabel("Částka",{exact:true}).getAttribute("min"),"0.01");
  assert.match(await manual.locator("#manual-kind-help").innerText(),/záporným znaménkem/);
  assert.ok(await manual.getByLabel("Datum a čas",{exact:true}).inputValue());
  assert.equal(await manual.getByLabel("Měna",{exact:true}).inputValue(),"CZK");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"Transaction form overflows mobile viewport");
  await manual.getByRole("button",{name:"Zrušit",exact:true}).click();
  await manual.waitFor({state:"detached"});
  return {mobileWidth:390,accessibleNames:true,filterUrlRoundTrip:true,reset:true,manualFormNoWrite:true};
 }finally{if(viewport)await page.setViewportSize(viewport);}
}
