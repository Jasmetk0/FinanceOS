import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {extractDistribution,summarizeDistributionEvidence} from "../lib/shared/distribution-tax-evidence.ts";
import {readDistributionTaxEvidence} from "../lib/server/distribution-tax-evidence.ts";
const raw=(extra={})=>JSON.stringify({type:"ORDINARY",reference:"d1",ticker:"X_US_EQ",instrument:{ticker:"X_US_EQ",currency:"USD",isin:"US0378331005"},tickerCurrency:"USD",currency:"CZK",amount:180,quantity:10,grossAmountPerShare:1,paidOn:"2026-01-01T10:00:00Z",...extra});
const row=(extra={})=>({id:"d",accountId:"a",provider:"trading212",symbol:"X",date:"2026-01-01",kind:"dividend",amountCzk:180,raw:raw(),...extra});
test("native gross candidate and account amount stay distinct, no inferred tax or country",()=>{
 const d=extractDistribution(row());assert.deepEqual(d.grossCandidate,{currency:"USD",amount:10});assert.deepEqual(d.accountAmount,{currency:"CZK",amount:180});assert.equal(d.isin,"US0378331005");
 for(const input of [row({raw:null}),row({raw:raw({tickerCurrency:"GBP"})}),row({raw:raw({type:"RETURN_OF_CAPITAL"})}),row({raw:raw({quantity:0})}),row({date:"2026-01-02"})])assert.equal(extractDistribution(input).grossCandidate,null);
 assert.equal(extractDistribution(row({raw:raw({type:"RETURN_OF_CAPITAL"})})).classification,"other");
 for(const paidOn of ["2026-01-01T24:00:00Z","2026-01-01junk","2026-01-01T10:00:00+99:00"]){const d=extractDistribution(row({raw:raw({paidOn})}));assert.equal(d.grossCandidate,null);assert.equal(d.accountAmount,null);}
 assert.equal(extractDistribution(row({raw:raw({paidOn:"2026-01-01T00:01:00+02:00"})})).grossCandidate.amount,10);
});
test("duplicate references excluded, unknown types separate, signed withholding unlinked",()=>{
 const result=summarizeDistributionEvidence([row(),row({id:"dup"}),row({id:"other",raw:raw({reference:"d2",type:"INTEREST"})}),row({id:"unknown",raw:null}),row({id:"valid",raw:raw({reference:"d3"})}),row({id:"tax",kind:"withholding",amountCzk:-20}),row({id:"refund",kind:"withholding",amountCzk:5}),row({id:"missing",kind:"withholding",amountCzk:null})]);
 assert.deepEqual(result.counts,{ordinary:3,other:1,unknown:1,withholding:3});assert.equal(result.grossCount,1);assert.equal(result.duplicateCount,2);
 assert.deepEqual(result.tax,{knownCzk:-15,knownCount:2,missingCount:1});assert.equal(result.totals.length,2);
});
test("SQL year cutoff, supported accounts and independent withholding; all counts before detail cap",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT);
 CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT);
 CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,provider TEXT,kind TEXT,category TEXT,occurred_at TEXT,amount_czk REAL,raw_json TEXT,asset_id TEXT);
 INSERT INTO accounts VALUES ('a','brokerage'),('b','cash');INSERT INTO assets VALUES ('x','X');`);
 const insert=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?,?)");
 for(let i=0;i<105;i++)insert.run(String(i),"a","trading212","dividend",null,"2026-01-01",180,raw({reference:"d"+i}),"x");
 insert.run("tax","a","trading212","fee","withholding_tax","2026-01-01",-10,null,null);
 insert.run("future","a","trading212","dividend",null,"2026-12-02",180,null,"x");
 insert.run("cash","b","manual","dividend",null,"2026-01-01",180,null,"x");
 insert.run("bad","a","trading212","dividend",null,"2026-02-30",999,raw({reference:"bad"}),"x");
 insert.run("bad-tax","a","trading212","fee","withholding_tax","2026-01-01junk",-999,null,null);
 insert.run("undated-review","a","trading212","income","trading212_distribution_review",null,999,null,"x");
 insert.run("bad-cash","b","manual","dividend",null,"invalid",999,null,"x");
 const result=readDistributionTaxEvidence(db,2026,"2026-12-01");
 assert.equal(result.unassignedDateCount,3);
 assert.deepEqual(result.unassignedDatesByProvider,[{provider:"trading212",kind:"distribution",count:2},{provider:"trading212",kind:"withholding",count:1}]);
 const prior=readDistributionTaxEvidence(db,2025,"2025-12-31",true);
 assert.equal(prior.recordCount,0);assert.equal(prior.unassignedDateCount,3);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE id='bad'").get().n,1);
 assert.equal(result.recordCount,106);assert.equal(result.grossCount,105);assert.equal(result.details.length,100);assert.equal(result.tax.knownCzk,-10);
 assert.equal(result.totals.find(t=>t.metric==="gross").amount,1050);
});

test("all-date distribution reference conflicts exclude only selected candidate sums, retaining independent taxes and recorded flows",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT); CREATE TABLE assets(id TEXT PRIMARY KEY,symbol TEXT); CREATE TABLE transactions(id TEXT PRIMARY KEY,account_id TEXT,provider TEXT,kind TEXT,category TEXT,occurred_at TEXT,amount_czk REAL,raw_json TEXT,asset_id TEXT); INSERT INTO accounts VALUES ('a','brokerage'),('b','brokerage'),('c','cash'); INSERT INTO assets VALUES ('x','X');");
 const add=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?,?)");
 for(let i=1;i<=5;i++)add.run("d"+i,"a","trading212","dividend",null,"2026-01-01",180,raw({reference:"r"+i}),"x");
 add.run("bad","a","trading212","income","trading212_distribution_review","2026-02-30",999,raw({reference:"r1"}),"x");
 add.run("prior","a","trading212","dividend",null,"2025-01-01",180,raw({reference:"r2"}),"x");
 add.run("future","a","trading212","interest","trading212_distribution_interest","2027-01-01",180,raw({reference:"r3",type:"INTEREST"}),"x");
 add.run("other-account","b","trading212","dividend",null,"2025-01-01",180,raw({reference:"r4"}),"x");
 add.run("other-provider","a","manual","dividend",null,"2025-01-01",180,raw({reference:"r4"}),"x");
 add.run("other-scope","c","trading212","dividend",null,"2025-01-01",180,raw({reference:"r5"}),"x");
 add.run("tax","a","trading212","fee","withholding_tax","2026-01-01",-20,raw({reference:"r5"}),null);
 const before=db.prepare("SELECT * FROM transactions ORDER BY id").all();
 const result=readDistributionTaxEvidence(db,2026,"2026-12-01",true);
 assert.equal(result.recordCount,6);assert.equal(result.grossCount,2);assert.equal(result.duplicateCount,3);
 assert.deepEqual(result.unassignedDatesByProvider,[{provider:"trading212",kind:"distribution",count:1}]);
 assert.deepEqual(result.totals,[{metric:"account",currency:"CZK",amount:360,count:2},{metric:"gross",currency:"USD",amount:20,count:2}]);
 assert.deepEqual(result.tax,{knownCzk:-20,knownCount:1,missingCount:0});
 assert.deepEqual(result.details.filter(d=>d.duplicateReference).map(d=>d.id),["d1","d2","d3"]);
 for(const d of result.details.filter(d=>d.duplicateReference)){assert.equal(d.grossCandidate,null);assert.equal(d.accountAmount,null);assert.equal(d.recordedCzk,180);}
 assert.deepEqual(readDistributionTaxEvidence(db,2026,"2026-12-01").details,result.details);
 assert.deepEqual(db.prepare("SELECT * FROM transactions ORDER BY id").all(),before);
});
