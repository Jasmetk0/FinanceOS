import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";

/** Independent arithmetic oracle for the unmodified benchmark fixture.
 * Never call the production Dietz implementation to generate expectations. */
export async function checkLocalPortfolioReturn(page,base,file){
 assert.ok(file&&/financeos-bench-[^/\\]+[/\\]financeos\.sqlite$/.test(file),"Disposable fixture only");
 const db=new DatabaseSync(file);
 const viewport=page.viewportSize();
 const day=86400000;
 const dateNumber=d=>Date.parse(d+"T00:00:00Z")/day;
 const percent=text=>Number(text.replace(/[\s\u00a0\u202f%]/g,"").replace(",",".").replace("−","-"));
 try{
  db.exec("PRAGMA busy_timeout=5000");
  const asOf=new Date().toISOString().slice(0,10);
  const beginning=new Date(asOf+"T00:00:00Z");
  const month=beginning.getUTCMonth(),date=beginning.getUTCDate();
  beginning.setUTCDate(1);beginning.setUTCFullYear(beginning.getUTCFullYear()-1);
  beginning.setUTCDate(Math.min(date,new Date(Date.UTC(beginning.getUTCFullYear(),month+1,0)).getUTCDate()));
  const requested=beginning.toISOString().slice(0,10);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE type IN ('brokerage','crypto','p2p') AND (provider<>'trading212' OR id NOT LIKE 'bench-account-%')").get().n,0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE id NOT LIKE 'bench-tx-%' OR provider<>'trading212' OR currency<>'CZK' OR amount_czk IS NULL OR kind NOT IN ('deposit','withdrawal','buy','sell','dividend')").get().n,0);
  const valuations=db.prepare("SELECT substr(recorded_at,1,10) AS date,SUM(total_value_czk) AS value FROM snapshots WHERE account_id LIKE 'bench-account-%' AND quality='verified' AND substr(recorded_at,1,10)>=? AND substr(recorded_at,1,10)<? GROUP BY substr(recorded_at,1,10) ORDER BY date").all(requested,asOf);
  assert.ok(valuations.length>=2);
  const first=valuations[0],last=valuations.at(-1);
  assert.ok(first.value>0);
  const flows=db.prepare("SELECT substr(occurred_at,1,10) AS date,SUM(amount_czk) AS amount FROM transactions WHERE kind IN ('deposit','withdrawal') AND flow_scope='external' AND substr(occurred_at,1,10)>? AND substr(occurred_at,1,10)<=? GROUP BY substr(occurred_at,1,10) ORDER BY date").all(first.date,last.date);
  const calculate=(a,b)=>{
   const start=dateNumber(a.date),end=dateNumber(b.date);
   const selected=flows.filter(f=>f.date>a.date&&f.date<=b.date);
   const net=selected.reduce((sum,f)=>sum+f.amount,0);
   const weighted=selected.reduce((sum,f)=>sum+f.amount*(end-dateNumber(f.date))/(end-start),0);
   const capital=a.value+weighted;
   assert.ok(capital>0);
   return (b.value-a.value-net)/capital;
  };
  const expectedWhole=calculate(first,last)*100;
  let factor=1;
  for(let i=1;i<valuations.length;i++){
   assert.equal(dateNumber(valuations[i].date)-dateNumber(valuations[i-1].date),1);
   factor*=1+calculate(valuations[i-1],valuations[i]);
  }
  const expectedLinked=(factor-1)*100;
  const fallback=page.getByRole("region",{name:"Místní výnos bez benchmarku",exact:true});
  async function visit(){
   const response=await page.goto(base+"/indices?compare=1&bp=1R",{waitUntil:"load",timeout:60000});
   assert.ok(response?.ok());
   await fallback.waitFor({state:"visible"});
  }
  const coverage=page.getByRole("region",{name:"Pokrytí doloženými oceněními",exact:true});
  const requestedDays=dateNumber(asOf)-dateNumber(requested);
  async function verify(){
   assert.equal(await coverage.locator("[data-coverage-count]").innerText(),valuations.length+" / "+requestedDays);
   assert.equal(await coverage.locator("[data-coverage-dates]").innerText(),first.date+" až "+last.date);
   assert.equal(await coverage.locator("[data-coverage-edges]").innerText(),(dateNumber(first.date)-dateNumber(requested))+" / "+(dateNumber(asOf)-1-dateNumber(last.date)));
   assert.equal(await coverage.locator("[data-coverage-gap]").innerText(),"1 dní");
   const whole=fallback.locator('[data-local-return-value="whole"]'),linked=fallback.locator('[data-local-return-value="linked"]');
   await whole.waitFor({state:"visible"});
   assert.ok(Math.abs(percent(await whole.innerText())-expectedWhole)<=.0050001,"Whole local return differs from SQL oracle");
   assert.ok(Math.abs(percent(await linked.innerText())-expectedLinked)<=.0050001,"Linked local return differs from SQL oracle");
   assert.ok((await fallback.innerText()).includes(first.date+" až "+last.date));
   await fallback.locator("[data-portfolio-drawdown]").waitFor({state:"visible"});
   await fallback.locator("[data-portfolio-risk-adjusted]").waitFor({state:"visible"});
   assert.equal(await page.locator("[data-relative-risk]").count(),0);
  }
  await page.setViewportSize({width:390,height:844});
  await visit();await verify();
  const snapshots=db.prepare("SELECT COUNT(*) AS n FROM snapshots WHERE account_id LIKE 'bench-account-%'").get().n;
  assert.ok(snapshots>0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM snapshots WHERE account_id LIKE 'bench-account-%' AND quality='verified'").get().n,snapshots);
  try{
   assert.equal(db.prepare("UPDATE snapshots SET quality='partial' WHERE account_id LIKE 'bench-account-%'").run().changes,snapshots);
   await visit();
   assert.equal(await coverage.locator("[data-coverage-count]").innerText(),"0 / "+requestedDays);
   assert.equal(await coverage.locator("[data-coverage-gap]").innerText(),"—");
   assert.equal(await fallback.locator("[data-local-return-value]").count(),0);
   await fallback.getByText("Chybí dvě doložená ocenění s kladnou počáteční hodnotou.",{exact:true}).waitFor({state:"visible"});
   assert.equal(await fallback.locator("[data-portfolio-risk-adjusted]").count(),0);
  }finally{
   db.prepare("UPDATE snapshots SET quality='verified' WHERE account_id LIKE 'bench-account-%' AND quality='partial'").run();
   assert.equal(db.prepare("SELECT COUNT(*) AS n FROM snapshots WHERE account_id LIKE 'bench-account-%' AND quality='verified'").get().n,snapshots);
  }
  await visit();await verify();
  return {wholeOracle:true,linkedOracle:true,valuationCount:valuations.length,missingEvidenceSuppressed:true,relativeMetricsAbsent:true,restored:true};
 }finally{db.close();if(viewport)await page.setViewportSize(viewport);}
}
