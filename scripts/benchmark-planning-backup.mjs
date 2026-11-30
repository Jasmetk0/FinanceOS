import assert from "node:assert/strict";

const KEY="investment_plan_snapshot_v1";
const ASSET="bench-asset-4";
async function request(base,path,body){
  const res=await fetch(base+path,{cache:"no-store",signal:AbortSignal.timeout(60000),
    ...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
  const payload=await res.json();
  if(!res.ok)throw Error(path+" HTTP "+res.status+": "+String(payload.error||"").slice(0,200));
  return payload;
}
export async function checkPlanningBackup(page,base,fullRestore){
  const endpoint="/api/investment-plan-backup";
  const initial=await request(base,endpoint);
  assert.equal(initial.snapshot,null,"Synthetic test must start with no backup");
  const sample={version:1,dca:[{assetId:ASSET,label:"BENCH ASSET 4",start:"2027-01-01",frequency:"daily",amountCzk:250}],
    weights:[{assetId:ASSET,label:"BENCH ASSET 4",maxWeightPct:5}],budgets:[{assetId:ASSET,label:"BENCH ASSET 4",kind:"purchases",capCzk:25000}],
    lookthrough:[{key:"stock|isin:US5949181045",label:"MSFT",maxWeightPct:5}],
    sectors:[{sector:"Information Technology",label:"Information Technology",maxWeightPct:30}],locations:[{location:"United States",label:"United States",maxWeightPct:60}],
    fire:{version:1,records:[{id:"bench-fire",name:"Synthetic FIRE",inputs:{currentAge:30,years:50,retirementAfterYears:20,initialCzk:10000,monthlyContributionCzk:1000,annualContributionIncreasePct:2,expectedAnnualReturnPct:7,annualVolatilityPct:20,annualInflationPct:2,retirementIncomeMonthlyRealCzk:10000,goalWithdrawalRatePct:4,trials:100,seed:42}}]}};
  const saved=await request(base,endpoint,{expectedRevision:null,snapshot:sample});
  assert.deepEqual(saved.snapshot,sample);
  const exported=fullRestore?await request(base,"/api/export"):null;
  if(exported){
    const row=exported.planSettings.find(row=>row.key===KEY);
    assert.ok(row);
    assert.deepEqual(JSON.parse(row.value),sample);
  }
  await page.goto(base+"/settings",{waitUntil:"load"});
  const section=page.locator("[data-investment-plan-backup]");
  const auto=section.locator("[data-plan-autosave]");
  await section.getByRole("button",{name:"Načíst stav zálohy",exact:true}).click();
  await section.getByRole("button",{name:"Zapnout automatické ukládání",exact:true}).click();
  // Empty/divergent browser state may not overwrite the database.
  await auto.getByText("Nejprve sjednoť aktuální plány s databázovou kopií.",{exact:true}).waitFor({state:"visible"});
  assert.deepEqual((await request(base,endpoint)).snapshot,sample);
  await section.getByRole("button",{name:"Vypnout automatické ukládání",exact:true}).click();
  await section.getByRole("button",{name:"Načíst stav zálohy",exact:true}).click();
  page.once("dialog",dialog=>dialog.accept());
  await section.getByRole("button",{name:"Obnovit plány z databáze",exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("financeos.fire-scenarios.v1"))),sample.fire);
  await section.getByRole("button",{name:"Zapnout automatické ukládání",exact:true}).click();
  await auto.getByText("Automatické ukládání aktivní v této relaci.",{exact:true}).waitFor({state:"visible"});
  await page.getByRole("link",{name:"Plán",exact:true}).first().click();
  await page.waitForURL(url=>url.pathname==="/plan");
  const dca=page.locator("[data-dca-manager]");
  await dca.waitFor({state:"visible"});
  await dca.getByRole("combobox",{name:"Instrument DCA",exact:true}).selectOption(ASSET);
  await dca.getByRole("button",{name:"Upravit fázi 2027-01-01",exact:true}).click();
  await dca.getByRole("textbox",{name:"Částka fáze DCA (Kč)",exact:true}).fill("260");
  await dca.getByRole("button",{name:"Uložit fázi",exact:true}).click();
  await page.waitForFunction(async()=>{
    const r=await fetch("/api/investment-plan-backup",{cache:"no-store"});
    const p=await r.json();
    return r.ok&&p.snapshot?.dca[0]?.amountCzk===260;
  },null,{timeout:15000});
  const changed=await request(base,endpoint);
  assert.equal(changed.snapshot.dca[0].amountCzk,260);
  assert.deepEqual(changed.snapshot.weights,sample.weights);
  assert.deepEqual(changed.snapshot.budgets,sample.budgets);
  assert.deepEqual(changed.snapshot.lookthrough,sample.lookthrough);
  assert.deepEqual(changed.snapshot.sectors,sample.sectors);
  assert.deepEqual(changed.snapshot.locations,sample.locations);
  assert.deepEqual(changed.snapshot.fire,sample.fire);
  await page.reload({waitUntil:"load"});
  await page.goto(base+"/settings",{waitUntil:"load"});
  await section.locator('[data-plan-autosave="off"]').waitFor({state:"visible"});
  const bad={version:2,planSettings:[{key:KEY,value:"not-json",updated_at:"old"}]};
  const rejected=await fetch(base+"/api/restore",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(bad)});
  assert.equal(rejected.status,400);
  assert.deepEqual((await request(base,endpoint)).snapshot,changed.snapshot);
  if(exported){
    await request(base,"/api/restore",exported);
    const restored=await request(base,endpoint);
    assert.deepEqual(restored.snapshot,sample);
    assert.notEqual(restored.revision,changed.revision);
  }
  return {emptyBrowserProtected:true,sessionAutosave:true,otherPlanTypesPreserved:true,reloadDisablesAutosave:true,invalidRestoreRejected:true,fullExportRestore:fullRestore};
}
