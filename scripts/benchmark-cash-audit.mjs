import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {performance} from "node:perf_hooks";
import {readTrading212CashAudit,countUnresolvedTradeCash} from "../lib/server/trading212-cash-audit.ts";
import {inspectTradeCash} from "../lib/shared/trading212-cash-audit.ts";

// Exact pre-change materialized reader and stable sort, with shared unchanged
// classification. Keep this baseline isolated from candidate collection logic.
function legacyRows(db,accountId,from,through){
 const rows=db.prepare(`SELECT t.id,t.occurred_at,t.kind,t.category,t.amount,t.currency,t.amount_czk,t.raw_json,a.symbol
 FROM transactions t LEFT JOIN assets a ON a.id=t.asset_id
 WHERE t.provider='trading212' AND t.external_id LIKE 'order:%'
 AND (t.kind IN ('buy','sell') OR t.category='trading212_order_review')
 AND substr(t.occurred_at,1,10) BETWEEN ? AND ? AND (? IS NULL OR t.account_id=?)`).all(from,through,accountId,accountId);
 const n=v=>typeof v==="number"&&Number.isFinite(v)?v:null;
 return rows.map(r=>({id:String(r.id),date:String(r.occurred_at).slice(0,10),kind:String(r.kind),category:r.category===null?null:String(r.category),symbol:r.symbol===null?null:String(r.symbol),amount:n(r.amount),currency:String(r.currency),amountCzk:n(r.amount_czk),raw:r.raw_json}));
}
function legacyAudit(db){
 const rows=legacyRows(db,null,"2026-01-01","2026-12-01");
 const counts={wallet_match:0,wallet_conflict:0,order_value_only:0,trade_value_only:0,unresolved:0,nontrade:0};
 let missingCzk=0;
 const details=rows.map(row=>{const d=inspectTradeCash(row);counts[d.status]++;if(d.missingCzk)missingCzk++;return d;});
 details.sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
 return {year:2026,asOf:"2026-12-01",count:rows.length,counts,missingCzk,truncated:rows.length>100,details:details.slice(0,100)};
}
function legacyUnresolved(db){
 let count=0;
 for(const row of legacyRows(db,"a","0000-01-01","2026-12-01")){
  const d=inspectTradeCash(row);if(d.status!=="wallet_match"||d.missingCzk)count++;
 }
 return count;
}

// Separate both the SQL materialization and the legacy unbounded detail sort
// from the candidate cursor and bounded stable top-100 collection.
// Separate fresh processes prevent the baseline peak RSS from contaminating the candidate.
const script=fileURLToPath(import.meta.url);
if(process.argv[2]==="--sample"){
 const [file,mode]=process.argv.slice(3);
 assert.ok(["materialized","streamed"].includes(mode));
 const db=new DatabaseSync(file,{readOnly:true});
 try{
  global.gc?.();
  const startRss=process.memoryUsage().rss;
  const start=performance.now();
  const audit=mode==="materialized"?legacyAudit(db):readTrading212CashAudit(db,2026,"2026-12-01");
  const unresolved=mode==="materialized"?legacyUnresolved(db):countUnresolvedTradeCash(db,"a","2026-12-01");
  const result={audit,unresolved};
  const elapsedMs=performance.now()-start;
  const peakRssKiB=process.resourceUsage().maxRSS;
  const digest=createHash("sha256").update(JSON.stringify(result)).digest("hex");
  const count=audit.count;assert.equal(audit.details.length,100);
  console.log(JSON.stringify({mode,count,digest,elapsedMs,startRssKiB:startRss/1024,peakRssKiB}));
 }finally{db.close();}
}else{
 const sizes=[10000,50000,150000];
 const samples=3;
 const directory=mkdtempSync(join(tmpdir(),"financeos-cash-audit-"));
 const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
 try{
  const file=join(directory,"fixture.sqlite");
  const db=new DatabaseSync(file);
  try{
   db.exec("CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT); CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,provider TEXT,external_id TEXT,occurred_at TEXT,kind TEXT,category TEXT,amount REAL,currency TEXT,amount_czk REAL,raw_json TEXT,asset_id TEXT); CREATE INDEX idx_transactions_occurred ON transactions(occurred_at); CREATE INDEX idx_transactions_account ON transactions(account_id); INSERT INTO assets VALUES ('x','X');");
   const add=db.prepare("INSERT INTO transactions VALUES (?,?,'trading212',?,?,?,? ,?,'CZK',?,?,'x')");
   for(const size of sizes){
    const count=db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n;
    db.exec("BEGIN");
    for(let i=count;i<size;i++){
     const kind=i%2===0?"buy":"sell",amount=kind==="buy"?-105:105;
     const date=new Date(Date.UTC(2026,0,1+(i*79)%300)).toISOString();
     const payload=i%13===0?null:JSON.stringify({order:{side:kind.toUpperCase(),currency:"CZK",filledValue:300,instrument:{currency:"USD"}},fill:{type:"TRADE",quantity:2,price:50,walletImpact:{netValue:i%7===0?104:105,currency:"CZK"}},fixturePadding:"x".repeat(256),fixtureId:i});
     add.run("id"+i,i%3===0?"a":"b","order:"+i,date,kind,i%19===0?"trading212_order_review":null,amount,i%17===0?null:amount,payload);
    }
    db.exec("COMMIT");
    const results=[];
    for(let i=0;i<samples;i++)for(const mode of (i%2===0?["materialized","streamed"]:["streamed","materialized"])){
     const child=spawnSync(process.execPath,["--expose-gc",script,"--sample",file,mode],{encoding:"utf8",timeout:120000,maxBuffer:1024*1024});
     if(child.status!==0)throw Error("Sample failed: "+child.stderr);
     const sample=JSON.parse(child.stdout.trim());
     assert.equal(sample.count,size);
     if(results.length)assert.equal(sample.digest,results[0].digest,"Cash audit evidence changed");
     results.push(sample);
    }
    const summary=Object.fromEntries(["materialized","streamed"].map(mode=>{
     const rows=results.filter(row=>row.mode===mode);
     return [mode,{medianMs:median(rows.map(row=>row.elapsedMs)),medianPeakRssKiB:median(rows.map(row=>row.peakRssKiB)),medianStartRssKiB:median(rows.map(row=>row.startRssKiB))}];
    }));
    console.log("CASH_AUDIT_BENCHMARK "+JSON.stringify({size,samples,parity:true,digest:results[0].digest,...summary,raw:results}));
   }
  }finally{db.close();}
 }finally{rmSync(directory,{recursive:true,force:true});}
}
