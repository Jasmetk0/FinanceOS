import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {performance} from "node:perf_hooks";
import {readTransactionPage as candidate} from "../lib/server/transaction-history.mjs";
import {summarizeSamples} from "./benchmark-stats.mjs";
if(process.argv.length!==3)throw Error("Usage: node scripts/inspect-ledger-count-reuse.mjs BASELINE_MODULE");
const {readTransactionPage:baseline}=await import(pathToFileURL(resolve(process.argv[2])).href);
const profiles=[];
for(const size of [2000,50000]){
 const db=new DatabaseSync(":memory:");
 try{
  db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,name TEXT);
  CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,name TEXT);
  CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,asset_id TEXT,provider TEXT,external_id TEXT,kind TEXT,occurred_at TEXT,currency TEXT,amount REAL,amount_czk REAL,quantity REAL,price REAL,fee REAL,note TEXT,category TEXT,source_label TEXT,flow_scope TEXT,transfer_value_czk REAL);
  CREATE INDEX idx_transactions_occurred ON transactions(occurred_at DESC);
  CREATE INDEX idx_transactions_account_occurred ON transactions(account_id,occurred_at ASC);
  CREATE INDEX idx_transactions_account_kind_scope ON transactions(account_id,kind,flow_scope,occurred_at ASC);
  INSERT INTO accounts VALUES('a','Český účet'),('b','Broker B');
  INSERT INTO assets VALUES('x','BENCH','Synthetic asset');`);
  const insert=db.prepare("INSERT INTO transactions VALUES(?,?,'x',?,?,?,?,'CZK',?,?,NULL,NULL,NULL,?,NULL,NULL,?,NULL)");
  db.exec("BEGIN");
  for(let i=0;i<size;i++){
   const kind=i%10===0?"deposit":"buy";
   insert.run("tx"+String(i).padStart(6,"0"),i%3?"a":"b",i%3?"trading212":"other",String(i),kind,new Date(Date.UTC(2024,0,1)+Math.floor(i/10)*86400000).toISOString(),kind==="buy"?-100:100,i%29===0?null:kind==="buy"?-100:100,i%11===0?"Žluťoučký":null,kind==="deposit"?"external":"not_applicable");
  }
  db.exec("COMMIT");
  const queries=[{name:"default",query:{}},{name:"page-2",query:{page:"2"}},{name:"filtered",query:{provider:"trading212",kind:"buy"}},{name:"literal-search",query:{q:"žluťoučký"}}];
  const measurements=[];
  for(const {name,query} of queries){
   const expected=baseline(db,query);assert.deepEqual(candidate(db,query),expected);
   const times={baseline:[],candidate:[]};
   for(let i=0;i<9;i++){
    const order=i%2?["candidate","baseline"]:["baseline","candidate"];
    for(const mode of order){
     const start=performance.now();
     const result=(mode==="baseline"?baseline:candidate)(db,query);
     times[mode].push(performance.now()-start);
     assert.deepEqual(result,expected);
    }
   }
   measurements.push({name,matched:expected.matched,exactResultMatch:true,baseline:summarizeSamples(times.baseline),candidate:summarizeSamples(times.candidate),raw:times});
  }
  profiles.push({size,measurements});
 }finally{db.close();}
}
console.log(JSON.stringify({scope:"synthetic in-memory SQL and JS query path, no HTTP/browser or disk latency claim",node:process.version,profiles},null,2));
