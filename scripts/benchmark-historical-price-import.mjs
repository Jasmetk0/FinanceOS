import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";

/** Actual browser and HTTP writes, only on the disposable benchmark fixture.
 * CZK quotations deliberately avoid external FX dependencies. */
export async function checkHistoricalPriceImport(page,base,file){
 assert.ok(file&&/financeos-bench-/.test(file),"Only use an isolated benchmark database");
 const db=new DatabaseSync(file,{readOnly:true});
 const dates=["2000-01-03","2000-01-04","2000-01-05","2000-01-06"];
 const endpoint=base+"/api/import/prices";
 try{
  const asset=db.prepare("SELECT id FROM assets ORDER BY id LIMIT 1").get();
  assert.ok(asset?.id);
  const assetId=String(asset.id);
  const snapshot=()=>db.prepare("SELECT price_date,close,currency,close_czk,source,imported_at FROM asset_prices WHERE asset_id=? AND price_date IN (SELECT value FROM json_each(?)) ORDER BY price_date").all(assetId,JSON.stringify(dates)).map(row=>({...row}));
  assert.deepEqual(snapshot(),[],"Synthetic import days must be unused");
  const input=(rows,source="price-import-test")=>({assetId,defaultCurrency:"CZK",source,rows:rows.map(([date,close])=>({date,close,currency:"CZK"}))});
  const post=async(body,status=200,headers={})=>{
   const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
   const payload=await response.json();
   assert.equal(response.status,status,JSON.stringify(payload));
   assert.match(response.headers.get("cache-control")??"",/no-store/);
   assert.equal(response.headers.get("x-content-type-options"),"nosniff");
   return payload;
  };
  const review=async body=>(await post({...body,action:"review"})).review;
  const seed=input([[dates[0],10],[dates[1],20]],"original-evidence");
  await post({...seed,action:"review"},403,{Origin:"https://example.invalid","Sec-Fetch-Site":"cross-site"});
  await post(seed,409);
  assert.deepEqual(snapshot(),[]);
  const initial=await review(seed);
  assert.deepEqual([initial.newCount,initial.changedCount,initial.unchanged],[2,0,0]);
  assert.deepEqual(snapshot(),[],"Review must not write");
  assert.equal((await post({...seed,reviewFingerprint:initial.fingerprint})).result.imported,2);
  const seeded=snapshot();
  assert.deepEqual(seeded.map(r=>[r.close,r.close_czk,r.source]),[[10,10,"original-evidence"],[20,20,"original-evidence"]]);

  const response=await page.goto(base+"/history",{waitUntil:"load",timeout:60000});
  assert.ok(response?.ok());
  const importer=page.locator("#history-import");
  await importer.getByRole("heading",{name:"Historical price CSV",exact:true}).waitFor({state:"visible"});
  await importer.getByRole("combobox",{name:"Asset",exact:true}).selectOption(assetId);
  await importer.getByLabel("Default currency",{exact:true}).fill("CZK");
  await importer.getByLabel("Source label",{exact:true}).fill("browser-evidence");
  const csv=["Date,Close,Currency",dates[0]+",10,CZK",dates[1]+",21,CZK",dates[2]+",30,CZK",dates[2]+",30,CZK","bad,0,CZK"].join("\n");
  await importer.locator('input[type="file"]').setInputFiles({name:"synthetic-prices.csv",mimeType:"text/csv",buffer:Buffer.from(csv)});
  const reviewButton=importer.getByRole("button",{name:"Zkontrolovat import",exact:true});
  const panel=importer.getByRole("region",{name:"Kontrola importu cen",exact:true});
  const runReview=async()=>{
   const [http]=await Promise.all([page.waitForResponse(r=>r.url()===endpoint&&r.request().method()==="POST"),reviewButton.click()]);
   assert.equal(http.status(),200);
   assert.deepEqual((await http.json()).review.examples.map(r=>[r.date,r.oldClose,r.newClose]),[[dates[1],20,21]]);
   await panel.waitFor({state:"visible"});
   assert.match(await panel.innerText(),/Nové: 1 · shodné \(ponechány\): 1 · rozdílné: 1/);
   assert.match(await panel.innerText(),/Přeskočí se 1 neplatných řádků/);
   assert.deepEqual(snapshot(),seeded);
  };
  await runReview();
  await importer.getByLabel("Source label",{exact:true}).fill("browser-confirmed");
  await panel.waitFor({state:"detached"});
  await runReview();
  const [saved]=await Promise.all([page.waitForResponse(r=>r.url()===endpoint&&r.request().method()==="POST"),panel.getByRole("button",{name:"Uložit pouze 1 nových cen",exact:true}).click()]);
  assert.equal(saved.status(),200);
  const result=(await saved.json()).result;
  assert.deepEqual([result.imported,result.unchanged,result.preservedChanged,result.duplicates,result.overwritten],[1,1,1,1,0]);
  await importer.getByText(/Uloženo 1 cen pro/).waitFor({state:"visible"});
  const afterSafe=snapshot();
  assert.deepEqual(afterSafe.slice(0,2),seeded);
  assert.deepEqual([afterSafe[2].close,afterSafe[2].close_czk,afterSafe[2].source],[30,30,"browser-confirmed"]);

  // A second client updates one reviewed row. The original approval must
  // not overwrite it or insert another otherwise valid new row.
  const stale=input([[dates[1],22],[dates[3],40]],"stale-client");
  const staleReview=await review(stale);
  const competing=input([[dates[1],23]],"competing-client");
  const competingReview=await review(competing);
  const competingResult=(await post({...competing,reviewFingerprint:competingReview.fingerprint,overwrite:true})).result;
  assert.deepEqual([competingResult.imported,competingResult.overwritten],[1,1]);
  const afterCompeting=snapshot();
  await post({...stale,reviewFingerprint:staleReview.fingerprint,overwrite:true},409);
  assert.deepEqual(snapshot(),afterCompeting);
  assert.equal(afterCompeting.length,3);
  assert.equal(afterCompeting[1].close,23);
  const fresh=await review(stale);
  const updated=(await post({...stale,reviewFingerprint:fresh.fingerprint,overwrite:true})).result;
  assert.deepEqual([updated.imported,updated.overwritten],[2,1]);
  assert.deepEqual(snapshot().map(r=>[r.close,r.close_czk,r.source]),[[10,10,"original-evidence"],[22,22,"stale-client"],[30,30,"browser-confirmed"],[40,40,"stale-client"]]);
  // Introduce a deliberately absent conversion in the disposable fixture,
  // not in any user database. CZK makes the actual repair deterministic.
  const writer=new DatabaseSync(file);
  try{
   assert.equal(Number(writer.prepare("UPDATE asset_prices SET close_czk=NULL WHERE asset_id=? AND price_date=?").run(assetId,dates[0]).changes),1);
  }finally{writer.close();}
  const missing=snapshot();
  assert.equal(missing[0].close_czk,null);
  const repair=input([[dates[0],10],[dates[1],22]],"repair-attempt");
  const repairReview=await review(repair);
  assert.deepEqual([repairReview.newCount,repairReview.changedCount,repairReview.unchanged,repairReview.repairableFx],[0,0,2,1]);
  assert.deepEqual(snapshot(),missing);
  const skippedRepair=(await post({...repair,reviewFingerprint:repairReview.fingerprint})).result;
  assert.deepEqual([skippedRepair.imported,skippedRepair.repairedFx,skippedRepair.remainingRepairableFx],[0,0,1]);
  assert.deepEqual(snapshot(),missing);
  const repaired=(await post({...repair,reviewFingerprint:repairReview.fingerprint,repairMissingFx:true})).result;
  assert.deepEqual([repaired.imported,repaired.overwritten,repaired.repairedFx,repaired.repairUnavailable,repaired.remainingRepairableFx,repaired.unchanged],[0,0,1,0,0,1]);
  const afterRepair=snapshot();
  assert.deepEqual(afterRepair,[{...missing[0],close_czk:10},...missing.slice(1)]);
  await post({...repair,reviewFingerprint:repairReview.fingerprint,repairMissingFx:true},409);
  assert.deepEqual(snapshot(),afterRepair);
  const repeatedReview=await review(repair);
  assert.equal(repeatedReview.repairableFx,0);
  assert.equal((await post({...repair,reviewFingerprint:repeatedReview.fingerprint,repairMissingFx:true})).result.repairedFx,0);
  assert.deepEqual(snapshot(),afterRepair);
  return {reviewReadOnly:true,crossOriginRejected:true,unreviewedRejected:true,browserPreview:true,editInvalidation:true,defaultPreservesExisting:true,staleReviewRejected:true,explicitOverwrite:true,exactCzk:true,explicitFxRepair:true,fxRepairPreservesProvenance:true,fxRepairIdempotent:true};
 }finally{db.close();}
}
