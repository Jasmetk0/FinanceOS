import assert from "node:assert/strict";

/** Verify the three distinct displayed capital measures against the existing
 * row-level accounting identity, without modifying the disposable database. */
export async function checkPerformancePresentation(page,base){
 const viewport=page.viewportSize();
 const money=value=>Number(value.replace(/[\s\u00a0\u202f]/g,"").replace("Kč","").replace("−","-"));
 try{
  await page.setViewportSize({width:390,height:844});
  const response=await page.goto(base+"/performance",{waitUntil:"load",timeout:60000});
  assert.ok(response?.ok());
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
  return {capitalColumns:true,accountRows:rows.length,mobileTable:true,wholeCrownTolerance:2};
 }finally{if(viewport)await page.setViewportSize(viewport);}
}
