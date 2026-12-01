import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {performance} from "node:perf_hooks";
import {readPurchaseBudgetData,readCachedPurchaseBudgetData} from "../lib/server/purchase-budget-data.ts";

// Diagnostic only: a minimal in-memory SQLite fixture with the relevant
// existing transaction indexes. Never opens a real FinanceOS database.
// Candidate adds a covering partial index, NOT a production migration.
const profiles=[2000,50000,250000],repetitions=3,reads=7;
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const round=x=>Math.round(x*1000)/1000;
const planSql=`EXPLAIN QUERY PLAN SELECT asset_id, COUNT(*),
  SUM(CASE WHEN amount_czk < 0 AND amount_czk >= -1e300 THEN -amount_czk ELSE 0 END),
  SUM(CASE WHEN amount_czk < 0 AND amount_czk >= -1e300 THEN 0 ELSE 1 END)
  FROM transactions WHERE kind='buy' GROUP BY asset_id`;
function run(count,indexed){
 const db=new DatabaseSync(":memory:");
 try{
  db.exec(`
   CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,name TEXT,provider TEXT);
   CREATE TABLE holdings(id TEXT PRIMARY KEY,account_id TEXT,asset_id TEXT,market_value_czk REAL);
   CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,kind TEXT,flow_scope TEXT,occurred_at TEXT,asset_id TEXT,amount_czk REAL);
   CREATE INDEX idx_transactions_occurred ON transactions(occurred_at DESC);
   CREATE INDEX idx_transactions_account_occurred ON transactions(account_id,occurred_at ASC);
   CREATE INDEX idx_transactions_account_kind_scope ON transactions(account_id,kind,flow_scope,occurred_at ASC);
   CREATE INDEX idx_holdings_account ON holdings(account_id);
  `);
  if(indexed)db.exec("CREATE INDEX candidate_budget_buy_cover ON transactions(asset_id,amount_czk) WHERE kind='buy'");
  const asset=db.prepare("INSERT INTO assets VALUES(?,?,?,'trading212')");
  const holding=db.prepare("INSERT INTO holdings VALUES(?,?,?,?)");
  const tx=db.prepare("INSERT INTO transactions VALUES(?,?,?,?,?,?,?)");
  for(let i=0;i<100;i++){
   asset.run("asset-"+i,"BENCH"+i,"Synthetic "+i);
   if(i%4!==0)holding.run("holding-"+i,"account-"+i%5,"asset-"+i,i%19===0?null:i*100);
  }
  const start=performance.now();
  db.exec("BEGIN");
  for(let i=0;i<count;i++){
   const kind=i%10<6?"buy":i%10<8?"sell":"deposit";
   const id=i%97===0?null:"asset-"+(Math.floor(i/10)+i%10*11)%100;
   const amount=i%53===0?null:i%59===0?0:kind==="buy"?-(i%1000+1):100;
   tx.run("tx-"+i,"account-"+i%5,kind,"not_applicable",String(i).padStart(10,"0"),id,amount);
  }
  db.exec("COMMIT");
  const insertMs=performance.now()-start;
  const output=readPurchaseBudgetData(db);
  assert.equal(output.positions.length,100);
  assert.ok(output.unassignedBuyCount>0);
  assert.ok(output.positions.some(p=>p.unpricedBuyCount>0));
  const readMs=[];
  for(let i=0;i<reads;i++){
   const t=performance.now();
   const current=readPurchaseBudgetData(db);
   readMs.push(performance.now()-t);
   assert.deepEqual(current,output);
  }
  const cacheColdStart=performance.now();
  const cached=readCachedPurchaseBudgetData(db);
  const cacheMissMs=performance.now()-cacheColdStart;
  assert.deepEqual(cached,output);
  const cacheHitMs=[];
  for(let i=0;i<reads;i++){
   const t=performance.now();const hit=readCachedPurchaseBudgetData(db);cacheHitMs.push(performance.now()-t);
   assert.equal(hit,cached);
  }
  const plan=db.prepare(planSql).all().map(row=>row.detail);
  const bytes=Number(db.prepare("PRAGMA page_count").get().page_count)*Number(db.prepare("PRAGMA page_size").get().page_size);
  return {insertMs,readMs,cacheMissMs,cacheHitMs,bytes,plan,output};
 }finally{db.close();}
}
const report=[];
for(const count of profiles){
 const baseline=[],candidate=[];
 for(let i=0;i<repetitions;i++){
  // Alternate which variant runs first to reduce run-order bias.
  const order=i%2?[true,false]:[false,true];
  for(const indexed of order)(indexed?candidate:baseline).push(run(count,indexed));
  assert.deepEqual(candidate.at(-1).output,baseline.at(-1).output);
  assert.deepEqual(baseline.at(-1).output,baseline[0].output);
 }
 const summarize=r=>({readMedianMs:round(median(r.flatMap(x=>x.readMs))),insertMedianMs:round(median(r.map(x=>x.insertMs))),cacheMissMedianMs:round(median(r.map(x=>x.cacheMissMs))),cacheHitMedianMs:round(median(r.flatMap(x=>x.cacheHitMs))),rawCacheHitMs:r.map(x=>x.cacheHitMs.map(round)),databasePageBytes:r[0].bytes,aggregatePlan:r[0].plan,rawReadMs:r.map(x=>x.readMs.map(round)),rawInsertMs:r.map(x=>round(x.insertMs))});
 report.push({transactions:count,exactOutputMatch:true,baseline:summarize(baseline),candidate:summarize(candidate)});
}
console.log(JSON.stringify({scope:"synthetic minimal in-memory schema; no HTTP, disk or sync claims",node:process.version,repetitions,reads,profiles:report},null,2));
