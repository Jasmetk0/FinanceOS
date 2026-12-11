import assert from "node:assert/strict";

const endpoint="/api/investment-plan-backup";
const changedMessage="Záloha v databázi se mezitím změnila. Zobrazena je aktuální kopie; zkontroluj ji a spusť obnovu znovu.";
const restoredMessage="Kopie načtena do aktuální relace. Pokud prohlížeč blokuje zápis, změny nemusí přežít jeho zavření.";
export const planStorageKeys=[
  "financeos.dca.phases.v1","financeos.direct-position-limits.v1","financeos.position-budgets.v1",
  "financeos.xray.isin-limits.v1","financeos.xray.sector-limits.v1","financeos.xray.location-limits.v1",
  "financeos.fire-scenarios.v1","financeos.savings-goals.v1",
];
export function planStorageValues(snapshot){
  return [snapshot.dca,snapshot.weights,snapshot.budgets,snapshot.lookthrough??[],snapshot.sectors??[],snapshot.locations??[],
    snapshot.fire??{version:1,records:[]},snapshot.savingsGoals??{version:1,records:[]}];
}
async function readRemote(base){
  const response=await fetch(base+endpoint,{cache:"no-store",signal:AbortSignal.timeout(60000)});
  assert.equal(response.status,200);
  return response.json();
}

// A full JSON restore refreshes the current route without remounting this client.
// Keep that exact user path: loading a new page would hide a stale remote snapshot.
export async function checkPlanRestoreFreshness(page,base,exported,previous,expected){
  const section=page.locator("[data-investment-plan-backup]");
  const restore=section.getByRole("button",{name:"Obnovit plány z databáze",exact:true});
  const readLocal=()=>page.evaluate(keys=>keys.map(key=>localStorage.getItem(key)),planStorageKeys);
  await section.getByRole("button",{name:"Načíst stav zálohy",exact:true}).click();
  await section.getByText("Stav zálohy načten.",{exact:true}).waitFor({state:"visible"});
  await section.getByText(previous.updatedAt,{exact:true}).waitFor({state:"visible"});
  assert.deepEqual(await readRemote(base),previous);
  const localBefore=await readLocal();
  await section.evaluate(node=>{node.dataset.restoreMount="preserved";});
  const panel=page.locator("section").filter({has:page.getByRole("heading",{name:"Obnova ze zálohy",exact:true})});
  await panel.locator('input[type="file"]').setInputFiles({
    name:"planning-restore.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(exported)),
  });
  const dialogs=[];
  const onDialog=async dialog=>{dialogs.push(dialog.message());await dialog.accept();};
  page.on("dialog",onDialog);
  try{
    const refresh=page.waitForResponse(response=>new URL(response.url()).pathname==="/settings"&&response.request().headers().rsc==="1");
    await panel.getByRole("button",{name:"Restore backup",exact:true}).click();
    await panel.getByText(/^Obnova dokončena ·/).waitFor({state:"visible"});
    await (await refresh).finished();
    const latest=await readRemote(base);
    assert.deepEqual(latest.snapshot,expected);
    assert.notEqual(latest.revision,previous.revision);
    assert.equal(await section.getAttribute("data-restore-mount"),"preserved","Full restore must exercise the mounted client");
    await section.getByText(previous.updatedAt,{exact:true}).waitFor({state:"visible"});
    assert.deepEqual(await readLocal(),localBefore);
    assert.equal(dialogs.length,1,"Only the full restore has been confirmed");

    await restore.click();
    await Promise.race([
      section.getByText(changedMessage,{exact:true}).waitFor({state:"visible"}),
      section.getByText(restoredMessage,{exact:true}).waitFor({state:"visible"}),
    ]);
    assert.equal(dialogs.length,1,"A changed revision must be reviewed before destructive confirmation");
    assert.equal(await section.getByText(changedMessage,{exact:true}).isVisible(),true,"The current revision must be shown for review");
    assert.deepEqual(await readLocal(),localBefore,"An obsolete database revision must never overwrite local plans");
    await section.getByText(latest.updatedAt,{exact:true}).waitFor({state:"visible"});

    const failures=[
      {status:503,payload:{error:"Zkušební výpadek databáze"},message:"Zkušební výpadek databáze"},
      {status:200,payload:{...latest,revision:"invalid"},message:"Aktuální revizi zálohy se nepodařilo ověřit."},
      {status:200,payload:{...latest,snapshot:{...latest.snapshot,version:99}},message:"Nepodporovaná verze zálohy plánů."},
    ];
    for(const failure of failures){
      const handler=route=>route.fulfill({status:failure.status,contentType:"application/json",body:JSON.stringify(failure.payload)});
      await page.route(base+endpoint,handler);
      try{
        await restore.click();
        await section.getByText("Obnovení se nezdařilo; lokální plány zůstaly beze změny: "+failure.message,{exact:true}).waitFor({state:"visible"});
        assert.deepEqual(await readLocal(),localBefore,"Failed revision validation must preserve every local store");
        assert.deepEqual(await readRemote(base),latest,"Validation is read-only");
        assert.equal(dialogs.length,1);
      }finally{await page.unroute(base+endpoint,handler);}
    }

    // Native cross-tab storage events arrive while the freshness request is pending.
    // These three stores did not previously have a preflight guard.
    const other=await page.context().newPage();
    try{
      await other.goto(base+"/settings",{waitUntil:"load"});
      for(const [key,field] of [[planStorageKeys[0],"amountCzk"],[planStorageKeys[1],"maxWeightPct"],[planStorageKeys[2],"capCzk"]]){
        let release,entered;
        const gate=new Promise(resolve=>{release=resolve;});
        const started=new Promise(resolve=>{entered=resolve;});
        const handler=async route=>{entered();await gate;await route.continue();};
        await page.route(base+endpoint,handler);
        try{
          const click=restore.click();
          await started;
          const changed=await other.evaluate(({key,field})=>{
            const value=JSON.parse(localStorage.getItem(key));
            value[0][field]+=1;
            const raw=JSON.stringify(value);
            localStorage.setItem(key,raw);
            return raw;
          },{key,field});
          await page.waitForFunction(({key,raw})=>localStorage.getItem(key)===raw,{key,raw:changed});
          const beforeResume=await readLocal();
          release();
          await click;
          await section.getByText("Obnovení se nezdařilo; lokální plány zůstaly beze změny: Lokální plány se mezitím změnily.",{exact:true}).waitFor({state:"visible"});
          assert.deepEqual(await readLocal(),beforeResume,"A pending restore must preserve cross-tab edits and all other groups");
          assert.deepEqual(await readRemote(base),latest);
        }finally{release();await page.unroute(base+endpoint,handler);}
      }
    }finally{await other.close();}

    await restore.click();
    await section.getByText(restoredMessage,{exact:true}).waitFor({state:"visible"});
    assert.deepEqual((await readLocal()).map(raw=>JSON.parse(raw)),planStorageValues(expected));
    assert.deepEqual(await readRemote(base),latest,"Restoring the browser must not rewrite SQLite");
    return {mountedFullRestore:true,staleRevisionBlocked:true,failedReadPreserved:true,invalidRevisionPreserved:true,
      invalidSnapshotPreserved:true,crossTabDcaPreserved:true,crossTabWeightsPreserved:true,crossTabBudgetsPreserved:true,
      currentRevisionRestored:true,allEightGroupsRestored:true,databaseUnchangedByPlanRestore:true};
  }finally{page.off("dialog",onDialog);}
}
