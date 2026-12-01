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
  return {densityToggle:true,preferencesPersist:true,stableChartState:true,mobileSingleColumn:true,reset:true,privacyCurtain:true};
}
