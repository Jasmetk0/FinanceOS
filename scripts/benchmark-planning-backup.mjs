import assert from "node:assert/strict";
import {checkPlanRestoreFreshness} from "./benchmark-plan-restore-freshness.mjs";
import {readFile} from "node:fs/promises";
import {setTimeout as sleep} from "node:timers/promises";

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
  sample.savingsGoals={version:1,records:[{id:"bench-goal",name:"Synthetic goal",deadline:"2090-01-01",targetCzk:100000,reservedCzk:20000,monthlyCzk:500}]};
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
  await section.getByText("Kopie načtena do aktuální relace. Pokud prohlížeč blokuje zápis, změny nemusí přežít jeho zavření.",{exact:true}).waitFor({state:"visible"});
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("financeos.fire-scenarios.v1"))),sample.fire);
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("financeos.savings-goals.v1"))),sample.savingsGoals);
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
  let changed=await request(base,endpoint);
  assert.equal(changed.snapshot.dca[0].amountCzk,260);
  assert.deepEqual(changed.snapshot.weights,sample.weights);
  assert.deepEqual(changed.snapshot.budgets,sample.budgets);
  assert.deepEqual(changed.snapshot.lookthrough,sample.lookthrough);
  assert.deepEqual(changed.snapshot.sectors,sample.sectors);
  assert.deepEqual(changed.snapshot.locations,sample.locations);
  assert.deepEqual(changed.snapshot.fire,sample.fire);
  assert.deepEqual(changed.snapshot.savingsGoals,sample.savingsGoals);
  const observed=dca.getByRole("region",{name:"DCA plán versus evidence",exact:true});
  const observedStorage=await page.evaluate(()=>localStorage.getItem("financeos.dca.phases.v1"));
  await observed.getByRole("button",{name:"Zobrazit porovnání DCA",exact:true}).click();
  assert.equal(await observed.locator("[data-dca-observed-period]").count(),2);
  await observed.getByRole("combobox",{name:"Délka období porovnání DCA",exact:true}).selectOption("12");
  assert.equal(await observed.locator("[data-dca-observed-period]").count(),2);
  for(const node of await observed.locator("[data-dca-observed-pct]").all()){
    const value=await node.innerText();
    if(value!=="Nedoloženo"){const pct=Number(value.replace(/[^0-9,.-]/g,"").replace(",","."));assert.ok(Number.isFinite(pct)&&pct>=0&&pct<=100);}
  }
  await observed.getByRole("button",{name:"Skrýt porovnání DCA",exact:true}).click();
  assert.equal(await observed.locator("[data-dca-observed-period]").count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem("financeos.dca.phases.v1")),observedStorage);
  assert.deepEqual((await request(base,endpoint)).snapshot,changed.snapshot);
  // Exercise an actual download with an independently calculated daily
  // schedule. Use the reference date exported by the real rendered plan.
  const forecast=dca.getByRole("region",{name:"Víceletý výhled DCA",exact:true});
  await forecast.getByRole("combobox",{name:"Horizont výhledu DCA",exact:true}).selectOption("3");
  const growth=forecast.getByRole("textbox",{name:"Roční změna rozpočtu DCA",exact:true});
  const inflation=forecast.getByRole("textbox",{name:"Modelová roční inflace DCA",exact:true});
  const button=forecast.getByRole("button",{name:"Stáhnout výhled DCA (CSV)",exact:true});
  await growth.fill("4");
  await inflation.fill("21");
  await page.waitForFunction(()=>[...document.querySelectorAll("[data-dca-manager] button")].some(b=>b.textContent.trim()==="Stáhnout výhled DCA (CSV)"&&b.disabled));
  await inflation.fill("4");
  const [download]=await Promise.all([page.waitForEvent("download",{timeout:15000}),button.click()]);
  assert.equal(await download.failure(),null);
  const csv=await readFile(await download.path(),"utf8");
  assert.ok(csv.startsWith("\uFEFF"));
  const lines=csv.slice(1).trimEnd().split("\r\n").map(line=>line.split(";"));
  assert.equal(lines.length,4);
  assert.equal(lines[0].length,16);
  assert.equal(lines[0][0],"datum_vyhledu_utc");
  const asOf=lines[1][0], firstYear=Number(asOf.slice(0,4));
  const reference=Date.parse(asOf+"T00:00:00Z");
  assert.ok(Number.isFinite(reference));
  assert.equal(new Date(reference).toISOString().slice(0,10),asOf);
  assert.equal(download.suggestedFilename(),"financeos-dca-vyhled-"+asOf+".csv");
  const day=86400000,phaseStart=Date.parse("2027-01-01T00:00:00Z");
  let baseCents=0,modelCents=0,realBaseCents=0,realModelCents=0;
  const money=n=>(n/100).toFixed(2).replace(".",",");
  for(let i=0;i<3;i++){
    const year=firstYear+i,from=Date.UTC(year,0,1),to=Date.UTC(year+1,0,1);
    const annual=Math.max(0,(to-Math.max(from,phaseStart))/day)*26000;
    const remaining=Math.max(0,(to-Math.max(from,phaseStart,reference+day))/day)*26000;
    const factor=1.04**i,model=Math.round(remaining*factor);
    const realBase=Math.round(remaining/factor),realModel=Math.round(model/factor);
    baseCents+=remaining;modelCents+=model;realBaseCents+=realBase;realModelCents+=realModel;
    assert.deepEqual(lines[i+1],[asOf,String(firstYear),String(year),"4","4",
      ...[annual,remaining,model,baseCents,modelCents,modelCents-baseCents,
          realBase,realModel,realBaseCents,realModelCents,realModelCents-realBaseCents].map(money)]);
  }
  assert.ok(!csv.includes(ASSET)&&!csv.includes("BENCH ASSET"));
  assert.deepEqual((await request(base,endpoint)).snapshot,changed.snapshot);
  await download.delete();

  // Check calendar navigation separately from the multi-year projection.
  // The actual fixture has one daily phase starting in 2027; compute each
  // month independently using UTC calendar days, not the application helper.
  const horizon=forecast.getByRole("combobox",{name:"Horizont výhledu DCA",exact:true});
  const summaryRegion=dca.getByRole("region",{name:"Souhrn DCA",exact:true});
  const summaryYear=summaryRegion.getByRole("combobox",{name:"Souhrnný rok DCA",exact:true});
  const calendarYear=dca.getByRole("combobox",{name:"Rok kalendáře DCA",exact:true});
  const futureYear=Math.min(2200,firstYear+29);
  assert.ok(futureYear>firstYear+5,"Fixture must exercise an expanded calendar");
  const originalYear=await summaryYear.inputValue();
  const dcaStorageBefore=await page.evaluate(()=>localStorage.getItem("financeos.dca.phases.v1"));
  assert.equal(await summaryYear.locator('option[value="'+futureYear+'"]').count(),0);
  await horizon.selectOption("30");
  await summaryYear.selectOption(String(futureYear));
  await summaryRegion.getByText("Budoucí rok: zobrazen je pouze plán, nikoli uskutečněné nákupy.",{exact:true}).waitFor({state:"visible"});
  assert.equal(await calendarYear.inputValue(),String(futureYear));
  const monthlyTable=dca.getByRole("table").filter({has:page.getByRole("columnheader",{name:"Rozdíl dle evidence",exact:true})});
  const futureRows=monthlyTable.locator("tbody tr");
  await futureRows.first().getByRole("cell",{name:futureYear+"-01",exact:true}).waitFor({state:"visible"});
  assert.equal(await futureRows.count(),12);
  const parseCzk=value=>Number(value.replace(/[\s\u00a0\u202f]/g,"").replace("Kč","").replace(",","."));
  let annual=0;
  for(let month=0;month<12;month++){
    const row=await futureRows.nth(month).locator("td").allTextContents();
    const days=(Date.UTC(futureYear,month+1,1)-Date.UTC(futureYear,month,1))/day;
    annual+=days*260;
    assert.equal(row[0],futureYear+"-"+String(month+1).padStart(2,"0"));
    assert.equal(parseCzk(row[1]),days*260);
    assert.equal(parseCzk(row[2]),0);
    assert.equal(row[3],"—");
    assert.equal(row[4],"—");
    assert.equal(row[5],"0");
  }
  const summaryCells=await summaryRegion.locator("tbody tr").first().locator("td").allTextContents();
  assert.equal(parseCzk(summaryCells[1]),annual);
  assert.equal(parseCzk(summaryCells[2]),0);
  assert.equal(summaryCells[3],"—");
  // A selected distant year remains accessible after shortening the horizon.
  await horizon.selectOption("3");
  assert.equal(await summaryYear.inputValue(),String(futureYear));
  assert.equal(await calendarYear.inputValue(),String(futureYear));
  await calendarYear.selectOption(originalYear);
  assert.equal(await summaryYear.inputValue(),originalYear);
  assert.equal(await summaryYear.locator('option[value="'+futureYear+'"]').count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem("financeos.dca.phases.v1")),dcaStorageBefore);
  assert.deepEqual(await request(base,endpoint),changed,"Calendar navigation must not alter saved plans or their revision");

  // Real UI goal editing and autosave: retain DCA and other plan groups.
  const goalUi=page.locator("[data-savings-goal-preview]");
  await goalUi.getByRole("button",{name:"Upravit cíl Synthetic goal",exact:true}).click();
  await goalUi.getByRole("combobox",{name:"Priorita cíle",exact:true}).selectOption("high");
  await goalUi.getByRole("textbox",{name:"Měsíční spoření (Kč)",exact:true}).fill("750");
  await goalUi.getByRole("button",{name:"Uložit změny cíle",exact:true}).click();
  const updatedGoal={...sample.savingsGoals.records[0],monthlyCzk:750,priority:"high"};
  const expectedGoals={version:1,records:[updatedGoal]};
  // Poll in Node; waitForFunction can accept a truthy pending Promise
  // before the asynchronous predicate has actually checked the snapshot.
  const waitForGoals=async expected=>{
    const deadline=Date.now()+15000;
    do{
      const p=await request(base,endpoint);
      const records=p.snapshot?.savingsGoals?.records;
      if(Array.isArray(records)&&records.length===expected.length&&expected.every((g,i)=>Object.keys(g).every(key=>records[i][key]===g[key])))return;
      await sleep(100);
    }while(Date.now()<deadline);
    throw Error("Timed out waiting for expected goal backup");
  };
  await waitForGoals(expectedGoals.records);
  const updated=await request(base,endpoint);
  assert.deepEqual(updated.snapshot,{...changed.snapshot,savingsGoals:expectedGoals});
  await goalUi.getByRole("button",{name:"Nový cíl",exact:true}).click();
  await goalUi.getByRole("textbox",{name:"Název cíle",exact:true}).fill("Synthetic second goal");
  await goalUi.getByRole("combobox",{name:"Priorita cíle",exact:true}).selectOption("low");
  await goalUi.getByRole("textbox",{name:"Cílová částka (Kč)",exact:true}).fill("20000");
  await goalUi.getByRole("textbox",{name:"Již vyhrazeno (Kč)",exact:true}).fill("1000");
  await goalUi.getByRole("textbox",{name:"Měsíční spoření (Kč)",exact:true}).fill("1000");
  await goalUi.getByLabel("Termín cíle",{exact:true}).fill("2090-01-01");
  await goalUi.getByRole("button",{name:"Uložit nový cíl",exact:true}).click();
  await page.waitForFunction(async()=>{
    const r=await fetch("/api/investment-plan-backup",{cache:"no-store"});
    const p=await r.json();
    return r.ok&&p.snapshot?.savingsGoals?.records?.length===2;
  },null,{timeout:15000});
  const two=await request(base,endpoint);
  const second=two.snapshot.savingsGoals.records[1];
  assert.match(second.id,/^[a-zA-Z0-9_-]{1,80}$/);
  assert.notEqual(second.id,updatedGoal.id);
  assert.deepEqual(second,{id:second.id,name:"Synthetic second goal",deadline:"2090-01-01",
    targetCzk:20000,reservedCzk:1000,monthlyCzk:1000,priority:"low"});
  assert.deepEqual(two.snapshot,{...updated.snapshot,savingsGoals:{version:1,records:[updatedGoal,second]}});
  const parseMoney=text=>Number(text.replace(/[\s\u00a0\u202f]/g,"").replace("Kč","").replace(",",".").replace("−","-"));
  await goalUi.getByRole("textbox",{name:"Měsíční rozpočet na cíle (Kč)",exact:true}).fill("800");
  const allocation=goalUi.getByRole("region",{name:"Model rozdělení rozpočtu podle priorit",exact:true});
  const allocationRows=allocation.locator("tbody tr");
  await allocationRows.first().waitFor({state:"visible"});
  assert.equal(await allocationRows.count(),2);
  const high=await allocationRows.nth(0).locator("td").allTextContents();
  const low=await allocationRows.nth(1).locator("td").allTextContents();
  assert.equal(high[0],"Synthetic goal");assert.equal(high[1],"Vysoká");
  assert.equal(low[0],"Synthetic second goal");assert.equal(low[1],"Nízká");
  assert.deepEqual(high.slice(2).map(parseMoney),[750,9000,71000]);
  assert.deepEqual(low.slice(2).map(parseMoney),[50,600,18400]);

  // Both streams are counted once in the next full calendar month.
  const combined=page.locator("[data-combined-plan-budget]");
  await combined.getByRole("textbox",{name:"Společný měsíční rozpočet (Kč)",exact:true}).fill("1000");
  const firstCombined=combined.locator("tbody tr").first();
  await firstCombined.waitFor({state:"visible"});
  const cells=await firstCombined.locator("td").allTextContents();
  const referenceDate=new Date(reference);
  const from=Date.UTC(referenceDate.getUTCFullYear(),referenceDate.getUTCMonth()+1,1);
  const to=Date.UTC(referenceDate.getUTCFullYear(),referenceDate.getUTCMonth()+2,1);
  const dcaFirst=Math.max(0,(to-Math.max(from,phaseStart))/day)*260;
  assert.equal(cells[0],new Date(from).toISOString().slice(0,7));
  assert.deepEqual(cells.slice(1).map(parseMoney),[dcaFirst,1750,dcaFirst+1750,1000-dcaFirst-1750,1000]);
  const beforeModel=await page.evaluate(()=>[localStorage.getItem("financeos.fire-scenarios.v1"),localStorage.getItem("financeos.savings-goals.v1")]);
  const model=combined.getByRole("region",{name:"Model DCA s prioritami cílů",exact:true});
  await model.getByRole("button",{name:"Zobrazit model",exact:true}).click();
  const funded=Math.min(1000,dcaFirst);
  const modelCells=await model.locator("tbody tr").first().locator("td").allTextContents();
  assert.equal(modelCells[0],cells[0]);
  assert.deepEqual(modelCells.slice(1).map(parseMoney),[funded,dcaFirst-funded,1000-funded,0]);
  // A far-future deadline must never be shown as a missed deadline
  // merely because the twelve-month projection does not fund it fully.
  const projectedGoal=model.getByRole("row").filter({has:page.getByRole("cell",{name:"Synthetic goal",exact:true})});
  const projectedCells=await projectedGoal.locator("td").allTextContents();
  assert.equal(projectedCells[5],"Za horizontem modelu");
  assert.equal(projectedCells[6],"—");
  const fire=combined.getByRole("region",{name:"Srovnání DCA a FIRE",exact:true});
  await fire.getByRole("combobox",{name:"FIRE scénář pro srovnání",exact:true}).selectOption("bench-fire");
  const fireCells=await fire.locator("tbody tr").first().locator("td").allTextContents();
  assert.equal(fireCells[0],cells[0]);
  assert.deepEqual(fireCells.slice(1).map(parseMoney),[1000,dcaFirst,dcaFirst-1000]);
  const impact=combined.getByRole("region",{name:"Dopad rozpočtu na FIRE",exact:true});
  const assumption=impact.getByRole("checkbox");
  assert.equal(await assumption.isChecked(),false);
  assert.equal(await impact.locator("tbody tr").count(),0);
  await assumption.check();
  await impact.getByText("Modelový věk při zahájení čerpání: 50 let",{exact:false}).waitFor({state:"visible"});
  await impact.getByText("Roční průběh kapitálu v dnešních cenách",{exact:true}).click();
  assert.equal(await impact.locator("tbody tr").count(),21);
  const lastImpact=await impact.locator("tbody tr").last().locator("td").allTextContents();
  assert.equal(lastImpact[0],"50");
  assert.ok(lastImpact.slice(1).map(parseMoney).every(Number.isFinite));
  assert.ok(parseMoney(lastImpact[2])>=parseMoney(lastImpact[3]));
  const order=model.getByRole("combobox",{name:"Pořadí financování",exact:true});
  await order.selectOption("goals-first");
  const goalFirstCells=await model.locator("tbody tr").first().locator("td").allTextContents();
  assert.deepEqual(goalFirstCells.slice(1).map(parseMoney),[0,dcaFirst,1000,0]);
  const goalFirstImpact=await impact.locator("tbody tr").last().locator("td").allTextContents();
  assert.equal(goalFirstImpact[0],lastImpact[0]);
  assert.equal(parseMoney(goalFirstImpact[1]),parseMoney(lastImpact[1]));
  assert.equal(parseMoney(goalFirstImpact[2]),parseMoney(lastImpact[2]));
  assert.ok(parseMoney(goalFirstImpact[3])<=parseMoney(lastImpact[3]));
  await order.selectOption("dca-first");
  assert.deepEqual(await impact.locator("tbody tr").last().locator("td").allTextContents(),lastImpact);
  const combinedHorizon=combined.getByRole("combobox",{name:"Horizont rozpočtu",exact:true});
  await combinedHorizon.selectOption("60");
  assert.equal(await combined.locator("table").first().locator("tbody tr").count(),60);
  assert.equal(await model.locator("table").first().locator("tbody tr").count(),60);
  assert.equal(await fire.locator("tbody tr").count(),12);
  await impact.getByText(/nepokryté DCA v prvních 60 měsících/).waitFor({state:"visible"});
  const fiveYearImpact=await impact.locator("tbody tr").last().locator("td").allTextContents();
  assert.equal(fiveYearImpact[0],lastImpact[0]);
  assert.equal(parseMoney(fiveYearImpact[1]),parseMoney(lastImpact[1]));
  assert.ok(parseMoney(fiveYearImpact[2])>parseMoney(lastImpact[2]));
  assert.ok(parseMoney(fiveYearImpact[2])>=parseMoney(fiveYearImpact[3]));
  const combinedGrowth=combined.getByRole("textbox",{name:"Roční změna rozpočtu (%)",exact:true});
  await combinedGrowth.fill("10");
  const budgetRows=combined.locator("table").first().locator("tbody tr");
  assert.equal(parseMoney(await budgetRows.nth(11).locator("td").last().innerText()),1000);
  assert.equal(parseMoney(await budgetRows.nth(12).locator("td").last().innerText()),1100);
  assert.equal(parseMoney(await budgetRows.nth(48).locator("td").last().innerText()),1464.10);
  const increasedImpact=await impact.locator("tbody tr").last().locator("td").allTextContents();
  assert.equal(parseMoney(increasedImpact[1]),parseMoney(fiveYearImpact[1]));
  assert.equal(parseMoney(increasedImpact[2]),parseMoney(fiveYearImpact[2]));
  assert.ok(parseMoney(increasedImpact[3])>parseMoney(fiveYearImpact[3]));
  await combinedGrowth.fill("0");
  assert.deepEqual(await impact.locator("tbody tr").last().locator("td").allTextContents(),fiveYearImpact);
  await combinedHorizon.selectOption("12");
  assert.deepEqual(await impact.locator("tbody tr").last().locator("td").allTextContents(),lastImpact);
  assert.equal(await combined.locator("table").first().locator("tbody tr").count(),12);
  const budgetRisk=impact.getByRole("region",{name:"Monte Carlo dopad rozpočtu",exact:true});
  await budgetRisk.getByRole("button",{name:"Spustit Monte Carlo rozpočtu",exact:true}).click();
  await budgetRisk.getByRole("status").filter({hasText:"Výpočet dokončen"}).waitFor({state:"visible",timeout:180000});
  const riskRows=budgetRisk.locator("table").first().locator("tbody tr");
  assert.equal(await riskRows.count(),3);
  assert.deepEqual(await riskRows.locator("th").allTextContents(),["Původní FIRE","Plánované DCA","DCA s rozpočtem"]);
  const plannedRisk=await riskRows.nth(1).locator("td").allTextContents();
  const fundedRisk=await riskRows.nth(2).locator("td").allTextContents();
  assert.ok(parseMoney(plannedRisk[3])>=parseMoney(fundedRisk[3]));
  const quantileRows=budgetRisk.getByRole("table",{name:"Rozsah kapitálu při zahájení čerpání",exact:true}).locator("tbody tr");
  assert.equal(await quantileRows.count(),3);
  for(const row of await quantileRows.all()){
    const values=(await row.locator("td").allTextContents()).map(parseMoney);
    assert.ok(values.every(Number.isFinite));
    assert.ok(values[0]<=values[1]&&values[1]<=values[2]);
  }
  const deltaRows=budgetRisk.getByRole("table",{name:"Rozdíly scénářů FIRE",exact:true}).locator("tbody tr");
  assert.equal(await deltaRows.count(),3);
  assert.ok(parseMoney(await deltaRows.last().locator("td").last().innerText())<=0);
  const riskChart=budgetRisk.getByRole("region",{name:"Vývoj kapitálu Monte Carlo podle věku",exact:true});
  await riskChart.getByRole("img",{name:"Mediány a pásma P10 až P90 kapitálu",exact:true}).waitFor({state:"visible"});
  assert.equal(await riskChart.locator("svg polyline").count(),3);
  assert.equal(await riskChart.locator("svg polygon").count(),3);
  assert.equal(await riskChart.locator("[data-fire-budget-selected-age]").innerText(),"50");
  const ageSlider=riskChart.getByRole("slider",{name:"Věk pro zobrazení kapitálu",exact:true});
  await ageSlider.focus();
  await ageSlider.press("Home");
  assert.equal(await riskChart.locator("[data-fire-budget-selected-age]").innerText(),"30");
  await ageSlider.press("End");
  assert.equal(await riskChart.locator("[data-fire-budget-selected-age]").innerText(),"80");
  await riskChart.getByRole("button",{name:"Přejít na zahájení čerpání",exact:true}).click();
  assert.equal(await riskChart.locator("[data-fire-budget-selected-age]").innerText(),"50");
  await order.selectOption("goals-first");
  await budgetRisk.getByRole("status").filter({hasText:"Vstupy se změnily"}).waitFor({state:"visible"});
  assert.equal(await riskRows.count(),0);
  assert.equal(await quantileRows.count(),0);
  assert.equal(await deltaRows.count(),0);
  assert.equal(await riskChart.count(),0);
  await order.selectOption("dca-first");
  await assumption.uncheck();
  assert.equal(await impact.locator("tbody tr").count(),0);
  await fire.getByRole("combobox",{name:"FIRE scénář pro srovnání",exact:true}).selectOption("");
  assert.equal(await fire.locator("tbody tr").count(),0);
  await model.getByRole("button",{name:"Skrýt model",exact:true}).click();
  assert.equal(await model.locator("tbody tr").count(),0);
  assert.deepEqual(await page.evaluate(()=>[localStorage.getItem("financeos.fire-scenarios.v1"),localStorage.getItem("financeos.savings-goals.v1")]),beforeModel);
  assert.deepEqual((await request(base,endpoint)).snapshot,two.snapshot,"Scenario inputs must not alter stored plans");
  page.once("dialog",dialog=>dialog.accept());
  await goalUi.getByRole("button",{name:"Odstranit cíl Synthetic second goal",exact:true}).click();
  await waitForGoals(expectedGoals.records);
  changed=await request(base,endpoint);
  assert.deepEqual(changed.snapshot,updated.snapshot);
  // Cross-tab changes intentionally pause autosave. Local conflict
  // detection must protect drafts independently of the database copy.
  const beforeConflict=changed;
  const secondTab=await page.context().newPage();
  const goalKey="financeos.savings-goals.v1";
  const readGoals=tab=>tab.evaluate(key=>JSON.parse(localStorage.getItem(key)),goalKey);
  try{
    await secondTab.goto(base+"/plan",{waitUntil:"load"});
    const other=secondTab.locator("[data-savings-goal-preview]");
    const editName="Upravit cíl Synthetic goal";
    const monthlyName="Měsíční spoření (Kč)";
    const saveName="Uložit změny cíle";
    await goalUi.getByRole("button",{name:editName,exact:true}).click();
    await goalUi.getByRole("textbox",{name:monthlyName,exact:true}).fill("900");
    await other.getByRole("button",{name:editName,exact:true}).click();
    await other.getByRole("textbox",{name:"Již vyhrazeno (Kč)",exact:true}).fill("23000");
    await other.getByRole("button",{name:saveName,exact:true}).click();
    const concurrent={...updatedGoal,reservedCzk:23000};
    // Wait for the real cross-tab storage event. The draft stays intact.
    await goalUi.getByText(/23\s*000,00 Kč/).filter({hasText:"2090-01-01"}).waitFor({state:"visible"});
    assert.equal(await goalUi.getByRole("textbox",{name:monthlyName,exact:true}).inputValue(),"900");
    await goalUi.getByRole("button",{name:saveName,exact:true}).click();
    await goalUi.getByText(/Tento cíl se mezitím změnil nebo byl odstraněn/).waitFor({state:"visible"});
    assert.deepEqual(await readGoals(page),{version:1,records:[concurrent]});
    assert.deepEqual(await request(base,endpoint),beforeConflict,"Cross-tab changes must not silently overwrite the backup");
    // Reopen the current record, then add a separate goal from the other
    // tab. Saving this draft must preserve that unrelated goal.
    await goalUi.getByRole("button",{name:editName,exact:true}).click();
    await goalUi.getByRole("textbox",{name:monthlyName,exact:true}).fill("900");
    await other.getByRole("button",{name:"Nový cíl",exact:true}).click();
    await other.getByRole("textbox",{name:"Název cíle",exact:true}).fill("Concurrent synthetic goal");
    await other.getByRole("textbox",{name:"Cílová částka (Kč)",exact:true}).fill("10000");
    await other.getByLabel("Termín cíle",{exact:true}).fill("2090-01-01");
    await other.getByRole("button",{name:"Uložit nový cíl",exact:true}).click();
    await goalUi.getByRole("button",{name:"Upravit cíl Concurrent synthetic goal",exact:true}).waitFor({state:"visible"});
    const separate=(await readGoals(page)).records[1];
    assert.deepEqual(await readGoals(page),{version:1,records:[concurrent,separate]});
    await goalUi.getByRole("button",{name:saveName,exact:true}).click();
    const merged={...concurrent,monthlyCzk:900};
    await goalUi.getByText("Cíl uložen v tomto prohlížeči.",{exact:true}).waitFor({state:"visible"});
    assert.deepEqual(await readGoals(page),{version:1,records:[merged,separate]});
    // Delete the original goal in the other tab while the primary
    // still has a draft open. Saving must not resurrect the deleted goal.
    await goalUi.getByRole("textbox",{name:monthlyName,exact:true}).fill("950");
    secondTab.once("dialog",dialog=>dialog.accept());
    await other.getByRole("button",{name:"Odstranit cíl Synthetic goal",exact:true}).click();
    await goalUi.getByRole("button",{name:editName,exact:true}).waitFor({state:"detached"});
    await goalUi.getByRole("button",{name:saveName,exact:true}).click();
    await goalUi.getByText(/Tento cíl se mezitím změnil nebo byl odstraněn/).waitFor({state:"visible"});
    assert.deepEqual(await readGoals(page),{version:1,records:[separate]});
    assert.deepEqual(await request(base,endpoint),beforeConflict);
    // Client navigation preserves the session writer's blocked state.
    await page.getByRole("link",{name:"Nastavení",exact:true}).first().click();
    await page.waitForURL(url=>url.pathname==="/settings");
    await section.locator('[data-plan-autosave="blocked"]').waitFor({state:"visible"});
    await auto.getByText("Plány se změnily v jiné kartě. Načti a ověř kopii.",{exact:true}).waitFor({state:"visible"});
    await section.getByRole("button",{name:"Načíst stav zálohy",exact:true}).click();
    await section.getByRole("button",{name:"Zapnout automatické ukládání",exact:true}).click();
    await auto.getByText("Nejprve sjednoť aktuální plány s databázovou kopií.",{exact:true}).waitFor({state:"visible"});
    assert.deepEqual(await request(base,endpoint),beforeConflict);
    page.once("dialog",dialog=>dialog.accept());
    await section.getByRole("button",{name:"Uložit kopii do databáze",exact:true}).click();
    await waitForGoals([separate]);
    const reconciled=await request(base,endpoint);
    assert.deepEqual(reconciled.snapshot,{...updated.snapshot,savingsGoals:{version:1,records:[separate]}});
    // Restore the original synthetic state while still blocked; explicitly
    // reconcile again, then resume autosave for the remaining checks.
    // Observe the actual event in the primary tab before re-saving.
    await page.evaluate(key=>{window.__benchGoalStorageSeen=false;window.addEventListener("storage",function seen(e){if(e.key===key){window.removeEventListener("storage",seen);requestAnimationFrame(()=>requestAnimationFrame(()=>{window.__benchGoalStorageSeen=true;}));}});},goalKey);
    await secondTab.evaluate(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key:goalKey,value:expectedGoals});
    await page.waitForFunction(()=>window.__benchGoalStorageSeen===true);
    assert.deepEqual(await readGoals(page),expectedGoals);
    await section.getByRole("button",{name:"Načíst stav zálohy",exact:true}).click();
    page.once("dialog",dialog=>dialog.accept());
    await section.getByRole("button",{name:"Uložit kopii do databáze",exact:true}).click();
    await waitForGoals(expectedGoals.records);
    changed=await request(base,endpoint);
    assert.deepEqual(changed.snapshot,updated.snapshot);
    await section.getByRole("button",{name:"Zapnout automatické ukládání",exact:true}).click();
    await auto.getByText("Automatické ukládání aktivní v této relaci.",{exact:true}).waitFor({state:"visible"});
    await page.getByRole("link",{name:"Plán",exact:true}).first().click();
    await page.waitForURL(url=>url.pathname==="/plan");
  }finally{await secondTab.close();}
  await page.reload({waitUntil:"load"});
  await goalUi.getByRole("button",{name:"Upravit cíl Synthetic goal",exact:true}).waitFor({state:"visible"});
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("financeos.savings-goals.v1"))),expectedGoals);
  await page.goto(base+"/settings",{waitUntil:"load"});
  await section.locator('[data-plan-autosave="off"]').waitFor({state:"visible"});
  // Exercise explicit CPI confirmation and backup/restore at the end of
  // the existing scenario so the independent calendar oracles above remain
  // unchanged. The benchmark runs on a disposable synthetic database.
  await section.getByRole("button",{name:"Načíst stav zálohy",exact:true}).click();
  await section.getByRole("button",{name:"Zapnout automatické ukládání",exact:true}).click();
  await auto.getByText("Automatické ukládání aktivní v této relaci.",{exact:true}).waitFor({state:"visible"});
  await page.getByRole("link",{name:"Plán",exact:true}).first().click();
  await page.waitForURL(url=>url.pathname==="/plan");
  await dca.getByRole("combobox",{name:"Instrument DCA",exact:true}).selectOption(ASSET);
  const cpiPanel=dca.getByRole("region",{name:"Historická roční inflace ČSÚ",exact:true});
  const indexPanel=dca.getByRole("region",{name:"Inflační úprava DCA",exact:true});
  const cpiYear=cpiPanel.getByRole("combobox",{name:"Rok referenční inflace ČSÚ",exact:true});
  await cpiYear.selectOption("2025");
  assert.match(await cpiPanel.locator("[data-cpi-reference]").innerText(),/2,5\s*%/);
  const rate=indexPanel.getByRole("textbox",{name:"Zadaná inflace DCA (%)",exact:true});
  await cpiPanel.getByRole("button",{name:"Použít jako zadanou sazbu",exact:true}).click();
  assert.equal(await rate.inputValue(),"2.5");
  const indexStart=String(Math.max(firstYear+1,2028))+"-01-01";
  await indexPanel.getByLabel("Nová fáze od",{exact:true}).fill(indexStart);
  await indexPanel.getByRole("combobox",{name:"Zaokrouhlení inflační úpravy DCA",exact:true}).selectOption("0.01");
  const newPhase={...changed.snapshot.dca[0],start:indexStart,amountCzk:266.5,
    indexation:{baseStart:"2027-01-01",baseAmountCzk:260,ratePct:2.5,roundToCzk:0.01,asOf,
      source:{kind:"czso-annual-cpi",year:2025,snapshot:"2020-2025"}}};
  const indexedSnapshot={...changed.snapshot,dca:[...changed.snapshot.dca,newPhase]};
  assert.deepEqual(await request(base,endpoint),changed,"Copying the reference rate must not save a phase");
  await indexPanel.getByRole("button",{name:"Potvrdit novou fázi",exact:true}).click();
  const waitForDca=async expected=>{
    const deadline=Date.now()+15000;
    do{
      const data=await request(base,endpoint);
      try{assert.deepEqual(data.snapshot?.dca,expected);return data;}catch{}
      await sleep(100);
    }while(Date.now()<deadline);
    throw Error("Timed out waiting for indexed DCA backup");
  };
  const indexedBackup=await waitForDca(indexedSnapshot.dca);
  assert.deepEqual(indexedBackup.snapshot,indexedSnapshot);
  const keyDca="financeos.dca.phases.v1";
  const readDca=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),keyDca);
  assert.deepEqual(await readDca(),indexedSnapshot.dca);
  await dca.getByRole("button",{name:"Upravit fázi "+indexStart,exact:true}).waitFor({state:"visible"});
  await dca.getByText(/Inflační úprava:.*ČSÚ 2025/).waitFor({state:"visible"});
  // Disable autosave before intentionally creating a divergent local copy.
  await page.getByRole("link",{name:"Nastavení",exact:true}).first().click();
  await page.waitForURL(url=>url.pathname==="/settings");
  await section.getByRole("button",{name:"Vypnout automatické ukládání",exact:true}).click();
  await page.getByRole("link",{name:"Plán",exact:true}).first().click();
  await page.waitForURL(url=>url.pathname==="/plan");
  await dca.getByRole("combobox",{name:"Instrument DCA",exact:true}).selectOption(ASSET);
  await dca.getByRole("button",{name:"Upravit fázi "+indexStart,exact:true}).click();
  await dca.getByRole("textbox",{name:"Částka fáze DCA (Kč)",exact:true}).fill("270");
  await dca.getByRole("button",{name:"Uložit fázi",exact:true}).click();
  const {indexation:discarded,...manualPhase}=newPhase;
  assert.ok(discarded);
  assert.deepEqual(await readDca(),[changed.snapshot.dca[0],{...manualPhase,amountCzk:270}]);
  assert.deepEqual(await request(base,endpoint),indexedBackup);
  await page.getByRole("link",{name:"Nastavení",exact:true}).first().click();
  await page.waitForURL(url=>url.pathname==="/settings");
  await section.getByRole("button",{name:"Načíst stav zálohy",exact:true}).click();
  page.once("dialog",dialog=>dialog.accept());
  await section.getByRole("button",{name:"Obnovit plány z databáze",exact:true}).click();
  await section.getByText("Kopie načtena do aktuální relace. Pokud prohlížeč blokuje zápis, změny nemusí přežít jeho zavření.",{exact:true}).waitFor({state:"visible"});
  assert.deepEqual(await readDca(),indexedSnapshot.dca);
  assert.deepEqual(await request(base,endpoint),indexedBackup);
  await page.getByRole("link",{name:"Plán",exact:true}).first().click();
  await page.waitForURL(url=>url.pathname==="/plan");
  await dca.getByRole("combobox",{name:"Instrument DCA",exact:true}).selectOption(ASSET);
  await dca.getByText(/Inflační úprava:.*ČSÚ 2025/).waitFor({state:"visible"});
  // Live CPI browser scenario: use the real local GET and a deterministic
  // intercepted POST. No external traffic or actual portfolio data.
  const cpiUrl=base+"/api/reference/czech-annual-cpi";
  const passive=await fetch(cpiUrl,{cache:"no-store"});
  assert.equal(passive.status,200);
  assert.equal(passive.headers.get("cache-control"),"private, no-store");
  assert.equal((await passive.json()).status,"unavailable");
  const blocked=await fetch(cpiUrl,{headers:{Origin:"https://example.invalid"}});
  assert.equal(blocked.status,403);
  const observedAt=asOf+"T10:00:00.000Z";
  const rates=[8.5,10.7,2.1,3.9,4.7,1.8,0.1,2.8,1.9,2.5,2.8,6.3,1,1.5,1.9,3.3,1.4,0.4,0.3,0.7,2.5,2.1,2.8,3.2,3.8,15.1,10.7,2.4,2.5];
  const liveEvidence={status:"fresh",verifiedAt:observedAt,lastAttempt:{status:"ok",checkedAt:observedAt},
    data:{dataset:"CEN0101H",indicator:"6134J06",selection:"CEN0101HT01",updated:"2026-01-13T08:00Z",
      rows:rates.map((ratePct,i)=>({year:1997+i,ratePct}))}};
  let liveRequests=0;
  const liveHandler=async route=>{
    assert.equal(route.request().method(),"POST");
    assert.equal(route.request().postData(),null);
    liveRequests++;
    const data=liveRequests===1?{...liveEvidence,data:{...liveEvidence.data,selection:"WRONG"}}:liveEvidence;
    await route.fulfill({status:200,json:data,headers:{"Cache-Control":"private, no-store"}});
  };
  const livePanel=dca.getByRole("region",{name:"Živá roční inflace ČSÚ",exact:true});
  await page.route(cpiUrl,liveHandler);
  try{
    await livePanel.getByRole("button",{name:"Aktualizovat z ČSÚ",exact:true}).click();
    await livePanel.getByText("Ověřená živá data nejsou dostupná. Vestavěná sada zůstává k dispozici.",{exact:true}).waitFor({state:"visible"});
    assert.equal(await livePanel.getByRole("button",{name:"Použít živou sazbu do návrhu",exact:true}).count(),0);
    await livePanel.getByRole("button",{name:"Aktualizovat z ČSÚ",exact:true}).click();
    await livePanel.getByRole("combobox",{name:"Rok živé inflace ČSÚ",exact:true}).selectOption("2025");
    await livePanel.getByRole("button",{name:"Použít živou sazbu do návrhu",exact:true}).click();
    assert.equal(await rate.inputValue(),"2.5");
    assert.equal(liveRequests,2);
    const liveStart=String(Number(indexStart.slice(0,4))+1)+"-01-01";
    await indexPanel.getByLabel("Nová fáze od",{exact:true}).fill(liveStart);
    await indexPanel.getByRole("combobox",{name:"Zaokrouhlení inflační úpravy DCA",exact:true}).selectOption("0.01");
    assert.deepEqual(await readDca(),indexedSnapshot.dca);
    assert.deepEqual(await request(base,endpoint),indexedBackup);
    const livePhase={...newPhase,start:liveStart,amountCzk:273.16,indexation:{
      baseStart:indexStart,baseAmountCzk:266.5,ratePct:2.5,roundToCzk:0.01,asOf,
      source:{kind:"czso-annual-cpi-live",year:2025,observedRatePct:2.5,selection:"CEN0101HT01",updated:"2026-01-13T08:00:00.000Z",verifiedAt:observedAt}}};
    const liveSnapshot={...indexedSnapshot,dca:[...indexedSnapshot.dca,livePhase]};
    await indexPanel.getByRole("button",{name:"Potvrdit novou fázi",exact:true}).click();
    assert.deepEqual(await readDca(),liveSnapshot.dca);
    assert.deepEqual(await request(base,endpoint),indexedBackup,"Disabled autosave must not persist the new phase");
    await page.getByRole("link",{name:"Nastavení",exact:true}).first().click();
    await page.waitForURL(url=>url.pathname==="/settings");
    await section.getByRole("button",{name:"Načíst stav zálohy",exact:true}).click();
    page.once("dialog",dialog=>dialog.accept());
    await section.getByRole("button",{name:"Uložit kopii do databáze",exact:true}).click();
    changed=await waitForDca(liveSnapshot.dca);
    assert.deepEqual(changed.snapshot,liveSnapshot);
    await page.getByRole("link",{name:"Plán",exact:true}).first().click();
    await page.waitForURL(url=>url.pathname==="/plan");
    await dca.getByRole("combobox",{name:"Instrument DCA",exact:true}).selectOption(ASSET);
    await dca.getByRole("button",{name:"Odstranit fázi "+liveStart,exact:true}).click();
    assert.deepEqual(await readDca(),indexedSnapshot.dca);
    await page.getByRole("link",{name:"Nastavení",exact:true}).first().click();
    await page.waitForURL(url=>url.pathname==="/settings");
    await section.getByRole("button",{name:"Načíst stav zálohy",exact:true}).click();
    page.once("dialog",dialog=>dialog.accept());
    await section.getByRole("button",{name:"Obnovit plány z databáze",exact:true}).click();
  await section.getByText("Kopie načtena do aktuální relace. Pokud prohlížeč blokuje zápis, změny nemusí přežít jeho zavření.",{exact:true}).waitFor({state:"visible"});
    assert.deepEqual(await readDca(),liveSnapshot.dca);
    assert.deepEqual(await request(base,endpoint),changed);
  }finally{await page.unroute(cpiUrl,liveHandler);}
  await page.goto(base+"/settings",{waitUntil:"load"});
  const bad={version:2,planSettings:[{key:KEY,value:"not-json",updated_at:"old"}]};
  const rejected=await fetch(base+"/api/restore",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(bad)});
  assert.equal(rejected.status,400);
  assert.deepEqual((await request(base,endpoint)).snapshot,changed.snapshot);
  const restoreFreshness=exported?await checkPlanRestoreFreshness(page,base,exported,changed,sample):null;
  return {restoreFreshness,lifeGoalUiAutosave:true,lifeGoalMultiTabConflict:true,crossTabAutosavePauseAndReconcile:true,combinedBudgetUi:true,dcaProjectionCsv:true,dcaExtendedCalendarUi:true,dcaCpiBackupRestore:true,dcaLiveCpiBackupRestore:true,emptyBrowserProtected:true,sessionAutosave:true,otherPlanTypesPreserved:true,reloadDisablesAutosave:true,invalidRestoreRejected:true,fullExportRestore:fullRestore};
}
