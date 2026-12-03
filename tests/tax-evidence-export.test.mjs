import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {buildTaxEvidenceExport} from "../lib/server/tax-evidence-export.ts";
import {readFifoEvidence} from "../lib/server/fifo-evidence.ts";
import {readDistributionTaxEvidence} from "../lib/server/distribution-tax-evidence.ts";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,name TEXT,type TEXT);
 CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT,asset_class TEXT);
 CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,asset_id TEXT,kind TEXT,occurred_at TEXT,quantity REAL,amount_czk REAL,amount REAL,currency TEXT,category TEXT,flow_scope TEXT,provider TEXT,raw_json TEXT);
 INSERT INTO accounts VALUES ('a','Broker','brokerage'),('c','Crypto','crypto');
 INSERT INTO assets VALUES ('x','X','stock'),('btc','BTC','crypto');`);
 return db;
}
test("full export preserves every sale, distribution and lot fragment; normal UI stays capped",t=>{
 const db=fixture(t),insert=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)");
 for(let i=0;i<21;i++)insert.run("b"+i,"a","x","buy","2023-01-"+String(i+1).padStart(2,"0"),1,-100,-100,"CZK",null,null,"manual",null);
 insert.run("sale","a","x","sell","2026-01-01",21,3000,3000,"CZK",null,null,"manual",null);
 for(let i=0;i<105;i++){
  insert.run("s"+i,"a","x","sell","2026-02-01",1,100,100,"CZK",null,null,"manual",null);
  insert.run("d"+i,"a","x","dividend","2026-02-01",null,null,1,"USD",null,null,"manual",'{"private_marker":"DO_NOT_EXPORT"}');
  insert.run("m"+i,"c","btc","transfer","2026-02-01",1,null,1,"BTC",null,"internal","manual",null);
 }
 // Separate instrument avoids same-time ambiguity poisoning the 21-lot sale.
 db.exec("INSERT INTO assets VALUES ('y','Y','stock'); UPDATE transactions SET asset_id='y' WHERE id GLOB 's[0-9]*'");
 insert.run("bad-date","a","x","dividend","2026-02-30",null,999,999,"CZK",null,null,"manual",'{"private_marker":"DO_NOT_EXPORT"}');
 const result=buildTaxEvidenceExport(db,2026,"2026-12-01");
 assert.equal(result.securities.saleCount,106);assert.equal(result.securities.sales.length,106);
 assert.equal(result.securities.sales.find(s=>s.id==="sale").matches.length,21);
 assert.equal(result.grossSales.details.length,106);assert.equal(result.distributions.details.length,105);
 assert.equal(result.distributions.unassignedDateCount,1);
 assert.deepEqual(result.distributions.unassignedDatesByProvider,[{provider:"manual",kind:"distribution",count:1}]);
 assert.ok(!result.distributions.details.some(d=>d.id==="bad-date"));
 assert.equal(result.crypto.movementDetails.length,105);assert.equal(result.crypto.annual.netDifferenceCzk,null);
 assert.equal(result.distributions.details[0].recordedCzk,null);
 assert.ok(!JSON.stringify(result).includes("DO_NOT_EXPORT"));
 assert.equal(readFifoEvidence(db,2026,"2026-12-01").sales.length,100);
 assert.equal(readDistributionTaxEvidence(db,2026,"2026-12-01").details.length,100);
 assert.equal(db.isTransaction,false);
});
test("invalid year rejected and failed export rolls back only its own savepoint",t=>{
 const db=fixture(t);
 assert.throws(()=>buildTaxEvidenceExport(db,2025,"2026-12-01"),RangeError);
 db.exec("BEGIN; INSERT INTO accounts VALUES ('outer','Outer','cash'); ALTER TABLE transactions DROP COLUMN raw_json;");
 assert.throws(()=>buildTaxEvidenceExport(db,2026,"2026-12-01"));
 assert.equal(db.isTransaction,true);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE id='outer'").get().n,1);
 db.exec("ROLLBACK");
 assert.equal(db.isTransaction,false);
});

test("tax export preserves undated gross sale warning without exporting the malformed raw payload",t=>{
 const db=fixture(t),insert=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)");
 insert.run("undated-sale","a","x","sell","2026-02-30",1,999,999,"CZK",null,null,"manual",'{"private_marker":"DO_NOT_EXPORT"}');
 const result=buildTaxEvidenceExport(db,2026,"2026-12-01");
 assert.equal(result.grossSales.saleCount,0);
 assert.equal(result.securities.saleCount,0);assert.equal(result.securities.unassignedDateCount,1);assert.equal(result.securities.unassignedSaleCount,1);
 assert.equal(result.grossSales.unassignedDateCount,1);
 assert.deepEqual(result.grossSales.unassignedDatesByProvider,[{provider:"manual",count:1}]);
 assert.ok(!JSON.stringify(result).includes("DO_NOT_EXPORT"));
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,1);
});

test("tax export conservatively excludes duplicate candidate with unassignable ledger date",t=>{
 const db=fixture(t),insert=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)");
 const raw=JSON.stringify({order:{side:"SELL",status:"FILLED",instrument:{currency:"USD"}},fill:{id:123,type:"TRADE",quantity:-2,price:50,filledAt:"2026-01-01T10:00:00Z"},private_marker:"DO_NOT_EXPORT"});
 insert.run("dated-sale","a","x","sell","2026-01-01",2,2200,2200,"CZK",null,null,"trading212",raw);
 insert.run("undated-copy","a","x","sell","bad-date",2,2200,2200,"CZK",null,null,"trading212",raw);
 const result=buildTaxEvidenceExport(db,2026,"2026-12-01");
 assert.equal(result.grossSales.saleCount,1);assert.equal(result.grossSales.candidateCount,0);
 assert.equal(result.grossSales.unassignedDateCount,1);assert.equal(result.grossSales.reasons.duplicate_fill,1);
 assert.equal(result.grossSales.details[0].reason,"duplicate_fill");
 assert.equal(result.grossSales.details[0].candidate,null);
 assert.deepEqual(result.grossSales.currencies,[]);
 assert.ok(!JSON.stringify(result).includes("DO_NOT_EXPORT"));
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,2);
});

test("tax export blocks distribution candidates with cross-year reference conflict but retains recorded flows",t=>{
 const db=fixture(t),insert=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)");
 const raw=JSON.stringify({type:"ORDINARY",reference:"d1",ticker:"X_US_EQ",instrument:{ticker:"X_US_EQ",currency:"USD"},tickerCurrency:"USD",currency:"CZK",amount:180,quantity:10,grossAmountPerShare:1,paidOn:"2026-01-01T10:00:00Z",private_marker:"DO_NOT_EXPORT"});
 insert.run("dated-distribution","a","x","dividend","2026-01-01",null,180,180,"CZK",null,null,"trading212",raw);
 insert.run("prior-copy","a","x","dividend","2025-01-01",null,180,180,"CZK",null,null,"trading212",raw);
 const result=buildTaxEvidenceExport(db,2026,"2026-12-01");
 assert.equal(result.distributions.recordCount,1);assert.equal(result.distributions.grossCount,0);
 assert.equal(result.distributions.duplicateCount,1);assert.deepEqual(result.distributions.totals,[]);
 const d=result.distributions.details[0];assert.equal(d.duplicateReference,true);
 assert.equal(d.grossCandidate,null);assert.equal(d.accountAmount,null);assert.equal(d.recordedCzk,180);
 assert.ok(!JSON.stringify(result).includes("DO_NOT_EXPORT"));
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,2);
});
