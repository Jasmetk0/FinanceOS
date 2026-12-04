import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {performance} from "node:perf_hooks";
import {readAnnualReports} from "../lib/server/annual-report-evidence.ts";

// Both readers execute the identical SQL and identical ordered JS accumulation.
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
  const result=readAnnualReports(reader);
  const elapsedMs=performance.now()-start;
  const peakRssKiB=process.resourceUsage().maxRSS;
  const digest=createHash("sha256").update(JSON.stringify(result)).digest("hex");
  const count=result.reports.reduce((n,r)=>n+r.transactionCount,0)+result.unassignedDateCount;
  console.log(JSON.stringify({mode,count,digest,elapsedMs,startRssKiB:startRss/1024,peakRssKiB}));
 }finally{db.close();}
}else{
 const sizes=[10000,100000,500000];
 const samples=3;
 const directory=mkdtempSync(join(tmpdir(),"financeos-annual-cursor-"));
 const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
 try{
  const file=join(directory,"fixture.sqlite");
  const db=new DatabaseSync(file);
  try{
   db.exec("CREATE TABLE transactions(provider TEXT,kind TEXT,occurred_at TEXT,amount_czk REAL,quantity REAL,category TEXT); CREATE INDEX idx_transactions_occurred ON transactions(occurred_at);");
   const add=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?)");
   for(const size of sizes){
    const count=db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n;
    db.exec("BEGIN");
    for(let i=count;i<size;i++){
     const date=i%127===0?"2026-02-30":new Date(Date.UTC(2015,0,1+i%4200)).toISOString();
     add.run(["trading212","investown","kraken","mintos"][i%4],["buy","sell","dividend","interest","fee","transfer","deposit","withdrawal"][Math.floor(i/4)%8],date,i%17===0?null:(i%2===0?1:-1)*(i%10000)/100,1,i%13===0?"Investice":i%11===0?"withholding_tax":null);
    }
    db.exec("COMMIT");
    const results=[];
    for(let i=0;i<samples;i++)for(const mode of (i%2===0?["materialized","streamed"]:["streamed","materialized"])){
     const child=spawnSync(process.execPath,["--expose-gc",script,"--sample",file,mode],{encoding:"utf8",timeout:120000,maxBuffer:1024*1024});
     if(child.status!==0)throw Error("Sample failed: "+child.stderr);
     const sample=JSON.parse(child.stdout.trim());
     assert.equal(sample.count,size);
     if(results.length)assert.equal(sample.digest,results[0].digest,"Annual evidence changed");
     results.push(sample);
    }
    const summary=Object.fromEntries(["materialized","streamed"].map(mode=>{
     const rows=results.filter(row=>row.mode===mode);
     return [mode,{medianMs:median(rows.map(row=>row.elapsedMs)),medianPeakRssKiB:median(rows.map(row=>row.peakRssKiB)),medianStartRssKiB:median(rows.map(row=>row.startRssKiB))}];
    }));
    console.log("ANNUAL_CURSOR_BENCHMARK "+JSON.stringify({size,samples,parity:true,digest:results[0].digest,...summary,raw:results}));
   }
  }finally{db.close();}
 }finally{rmSync(directory,{recursive:true,force:true});}
}
