import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
assert.equal(process.env.GITHUB_ACTIONS,"true");
assert.equal(process.platform,"win32");
const [mode,client,file,oracle]=process.argv.slice(2);
assert.equal(process.argv.length,6);
assert.ok(resolve(file).toLowerCase().includes("financeos installed rehearsal"));
const {seedBenchmarkDatabase}=await import(pathToFileURL(join(resolve(client),"scripts/benchmark-fixture.mjs")).href);
if(mode==="seed")seedBenchmarkDatabase(file,{accounts:4,assets:20,transactions:2000,days:730},new Date().toISOString().slice(0,10));
const db=new DatabaseSync(file,{readOnly:true});
const result={};
try{
 assert.deepEqual(db.prepare("PRAGMA integrity_check").all().map(r=>r.integrity_check),["ok"]);
 assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM connections").get().n,0);
 const queries={
 accounts:"SELECT id,provider,external_id,currency,total_value_czk,cash_value_czk,invested_value_czk FROM accounts WHERE id LIKE 'bench-%' ORDER BY id",
 assets:"SELECT id,provider,external_id,symbol,asset_class,currency FROM assets WHERE id LIKE 'bench-%' ORDER BY id",
 holdings:"SELECT id,account_id,asset_id,quantity,average_price,current_price,market_value_czk FROM holdings WHERE id LIKE 'bench-%' ORDER BY id",
 transactions:"SELECT id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,asset_id,quantity,price,fee,flow_scope FROM transactions WHERE id LIKE 'bench-%' ORDER BY id",
 prices:"SELECT asset_id,price_date,close,close_czk,currency,source FROM asset_prices WHERE asset_id LIKE 'bench-%' ORDER BY asset_id,price_date",
 };
 for(const [key,sql] of Object.entries(queries)){
   const rows=db.prepare(sql).all();
   result[key]={rows:rows.length,sha256:createHash("sha256").update(JSON.stringify(rows)).digest("hex")};
 }
 assert.equal(result.accounts.rows,4);assert.equal(result.holdings.rows,20);assert.equal(result.transactions.rows,2000);
 assert.ok(result.assets.rows>0&&result.prices.rows>0);
}finally{db.close();}
if(mode==="record")writeFileSync(oracle,JSON.stringify(result,null,2),{flag:"wx"});
else if(mode==="verify")assert.deepEqual(result,JSON.parse(readFileSync(oracle,"utf8")));
else assert.equal(mode,"seed");
console.log(JSON.stringify({mode,tables:result}));
