import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {performance} from "node:perf_hooks";
import {readPricedHistoryInputs} from "../lib/server/priced-history-inputs.ts";

// Both readers execute the identical ordered SQL and construct identical final maps.
// The baseline adapter only replaces iterate() with all()[Symbol.iterator]().
// Separate fresh processes prevent the baseline peak RSS from contaminating the candidate.
const script=fileURLToPath(import.meta.url);
if(process.argv[2]==="--sample"){
 const [file,mode]=process.argv.slice(3);
 assert.ok(["materialized","streamed"].includes(mode));
 const db=new DatabaseSync(file,{readOnly:true});
 try{
  const reader=mode==="materialized"?{prepare(sql){return {iterate(){return db.prepare(sql).all()[Symbol.iterator]();}};}}:db;
  global.gc?.();
  const startRss=process.memoryUsage().rss;
  const start=performance.now();
  const result=readPricedHistoryInputs(reader);
  const elapsedMs=performance.now()-start;
  const peakRssKiB=process.resourceUsage().maxRSS;
  const evidence={events:[...result.eventsByAsset],prices:[...result.priceByAssetDate].map(([id,rows])=>[id,[...rows]]),excluded:[...result.excludedAssetIds]};
  const digest=createHash("sha256").update(JSON.stringify(evidence)).digest("hex");
  const eventCount=evidence.events.reduce((n,[,rows])=>n+rows.length,0);
  const priceCount=evidence.prices.reduce((n,[,rows])=>n+rows.length,0);
  console.log(JSON.stringify({mode,eventCount,priceCount,excludedCount:evidence.excluded.length,digest,elapsedMs,startRssKiB:startRss/1024,peakRssKiB}));
 }finally{db.close();}
}else{
 const sizes=[2000,20000,100000];
 const samples=3;
 const directory=mkdtempSync(join(tmpdir(),"financeos-history-cursor-"));
 const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
 try{
  const file=join(directory,"fixture.sqlite");
  const db=new DatabaseSync(file);
  try{
   db.exec("CREATE TABLE assets(id TEXT PRIMARY KEY); CREATE TABLE transactions(asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,category TEXT,raw_json TEXT); CREATE TABLE asset_prices(asset_id TEXT,price_date TEXT,close_czk REAL); CREATE INDEX idx_asset_prices_asset_date ON asset_prices(asset_id,price_date); CREATE INDEX idx_transactions_asset ON transactions(asset_id);");
   const asset=db.prepare("INSERT INTO assets VALUES(?)"),price=db.prepare("INSERT INTO asset_prices VALUES(?,?,?)"),event=db.prepare("INSERT INTO transactions VALUES(?,?,?,?,?,?)");
   for(const size of sizes){
    // 100 trade events and 400 distinct closes per asset. One affected
    // asset in every 20 is deliberately quarantined; no duplicate price keys.
    const assets=size/100;
    const existing=db.prepare("SELECT COUNT(*) AS n FROM assets").get().n;
    db.exec("BEGIN");
    for(let i=existing;i<assets;i++){
     const id="asset"+i;asset.run(id);
     for(let j=0;j<400;j++){
      const day=new Date(Date.UTC(2024,0,j+1)).toISOString().slice(0,10);
      price.run(id,day,10+j/100);
      if(j<100)event.run(id,j%2===0?"buy":"sell",day,0.25,null,null);
     }
     if(i%20===0)event.run(id,"buy","2026-02-30",1,null,null);
    }
    db.exec("COMMIT");
    const excluded=Math.ceil(assets/20);
    const results=[];
    for(let i=0;i<samples;i++)for(const mode of (i%2===0?["materialized","streamed"]:["streamed","materialized"])){
     const child=spawnSync(process.execPath,["--expose-gc",script,"--sample",file,mode],{encoding:"utf8",timeout:120000,maxBuffer:1024*1024});
     if(child.status!==0)throw Error("Sample failed: "+child.stderr);
     const sample=JSON.parse(child.stdout.trim());
     assert.equal(sample.eventCount,size-excluded*100);
     assert.equal(sample.priceCount,size*4);
     assert.equal(sample.excludedCount,excluded);
     if(results.length)assert.equal(sample.digest,results[0].digest,"History input evidence changed");
     results.push(sample);
    }
    const summary=Object.fromEntries(["materialized","streamed"].map(mode=>{
     const rows=results.filter(row=>row.mode===mode);
     return [mode,{medianMs:median(rows.map(row=>row.elapsedMs)),medianPeakRssKiB:median(rows.map(row=>row.peakRssKiB)),medianStartRssKiB:median(rows.map(row=>row.startRssKiB))}];
    }));
    console.log("HISTORY_CURSOR_BENCHMARK "+JSON.stringify({tradeRows:size+excluded,priceRows:size*4,samples,parity:true,digest:results[0].digest,...summary,raw:results}));
   }
  }finally{db.close();}
 }finally{rmSync(directory,{recursive:true,force:true});}
}
