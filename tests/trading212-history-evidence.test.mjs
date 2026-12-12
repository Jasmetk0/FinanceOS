import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {trading212EventDecisions,repairTrading212HistoryEvents} from "../lib/server/trading212-history-evidence.ts";
import {readDistributionTaxEvidence} from "../lib/server/distribution-tax-evidence.ts";
import {ACCOUNT_FLOW_GAP,PORTFOLIO_FLOW_GAP} from "../lib/server/performance-flow-gaps.ts";

const at="2026-03-19T13:40:00Z";
const instrument={ticker:"SAMPLE_EQ",isin:"US1000000000",currency:"USD"};
function event(id,raw){
  const cash=Boolean(raw.reference);
  return {id,external_id:(cash?"dividend:":"order:")+id,account_id:"a",account_currency:"CZK",kind:"adjustment",
    category:cash?"trading212_distribution_review":"trading212_order_review",flow_scope:"unclassified",
    occurred_at:at,currency:"CZK",amount:cash?8:0,amount_czk:cash?8:null,asset_id:"sec",ticker:instrument.ticker,
    isin:instrument.isin,quantity:null,raw_json:JSON.stringify(raw)};
}
const distribution=(id,type,extra={})=>event(id,{instrument,ticker:instrument.ticker,reference:id,currency:"CZK",
  amount:8,quantity:0.25,paidOn:at,type,...extra});
function leg(id,quantity,price,netValue,extra={}){
  return event(id,{order:{status:"FILLED",side:quantity>0?"BUY":"SELL",instrument,ticker:instrument.ticker,currency:"CZK"},
    fill:{id,quantity,price,type:"STOCK_SPLIT",filledAt:at,walletImpact:{currency:"CZK",netValue,taxes:[]},...extra}});
}
test("instrument payouts require source identity, unique account reference, matching money and date",()=>{
  const row=distribution("a","DIVIDEND_MANUFACTURED_PAYMENT");
  const other=distribution("b","TAX_EXEMPTED");
  const decide=(...rows)=>[...trading212EventDecisions(rows).keys()];
  assert.deepEqual(decide(row,other),["a","b"]);
  assert.deepEqual(decide(row,{...row,id:"dupe",external_id:"dividend:dupe"}),[]);
  assert.deepEqual(decide(row,{...row,id:"dupe",account_id:"other"}),["a","dupe"]);
  for(const type of ["RETURN_OF_CAPITAL","UNKNOWN","BONUS","DEMERGER",null])assert.deepEqual(decide(distribution("x",type)),[]);
  for(const change of [{raw_json:"malformed"},{amount_czk:null},{occurred_at:"2026-03-19"},{currency:"EUR"},
    {amount:20},{amount_czk:20},{ticker:"OTHER"},{external_id:"cash:a"}])assert.deepEqual(decide({...row,...change}),[]);
});
test("zero-cost grant and paired split are position changes only with complete evidence",()=>{
  const out=leg("a",-2,30,1200),into=leg("b",6,10,1200);
  const grant=leg("g",.2,0,0,{type:"CUSTOM_STOCK_DISTRIBUTION"});
  const decide=(...rows)=>trading212EventDecisions(rows);
  assert.equal(decide(grant).get("g").quantity,.2);
  assert.equal(decide(leg("g",.2,0,2,{type:"CUSTOM_STOCK_DISTRIBUTION"})).size,0);
  assert.equal(decide(leg("g",.2,0,0,{type:"FOP"})).size,0);
  assert.deepEqual([...decide(into,out).values()].map(r=>r.quantity),[-2,6]);
  for(const rows of [[out],[into],[out,into,into],[out,{...into,flow_scope:"external"}],[out,{...into,amount:1}],[out,{...into,account_id:"b"}],
    [out,leg("b",6,10,1199)],[out,leg("b",6,10,1200,{walletImpact:{netValue:1200,currency:"CZK",taxes:[{}]}})],
    [out,leg("b",6,11,1200)],[out,{...into,asset_id:"bad"}],[out,leg("b",6,10,1200,{filledAt:"2026-03-12"})]])
    assert.equal(decide(...rows).size,0);
});
test("SQLite migration preserves originals, isolates tax, invalidates only derived rows, reverses orphan and rolls back",t=>{
  const db=new DatabaseSync(":memory:");t.after(()=>db.close());
  db.exec(`
    CREATE TABLE accounts(id TEXT PRIMARY KEY,provider TEXT,currency TEXT,type TEXT);
    INSERT INTO accounts VALUES ('a','trading212','CZK','brokerage');
    CREATE TABLE assets(id TEXT PRIMARY KEY,provider TEXT,external_id TEXT,isin TEXT,symbol TEXT);
    INSERT INTO assets VALUES ('sec','trading212','SAMPLE_EQ','US1000000000','SAMPLE');
    CREATE TABLE transactions(id TEXT PRIMARY KEY,external_id TEXT,provider TEXT,account_id TEXT,kind TEXT,category TEXT,
       flow_scope TEXT,occurred_at TEXT,currency TEXT,amount REAL,amount_czk REAL,asset_id TEXT,quantity REAL,raw_json TEXT,transfer_value_czk REAL);
    CREATE TABLE snapshots(account_id TEXT,source TEXT,quality TEXT);
    INSERT INTO snapshots VALUES ('a','provider','verified'),('a','reconstructed','reconstructed');
  `);
  const put=db.prepare("INSERT INTO transactions VALUES (?,?,'trading212','a','adjustment',?,'unclassified',?,'CZK',?,?,'sec',NULL,?,NULL)");
  const events=[distribution("p","TAX_EXEMPTED"),leg("a",-2,20,900),leg("b",8,5,900)];
  for(const row of events)put.run(row.id,row.external_id,row.category,at,row.amount,row.amount_czk,row.raw_json);
  db.exec("CREATE TRIGGER stop BEFORE UPDATE ON transactions WHEN OLD.id='b' BEGIN SELECT RAISE(ABORT,'rollback'); END");
  assert.throws(()=>repairTrading212HistoryEvents(db),/rollback/);
  const gaps=()=>db.prepare("SELECT COUNT(*) n FROM transactions t WHERE "+ACCOUNT_FLOW_GAP+" OR "+PORTFOLIO_FLOW_GAP).get().n;
  assert.equal(gaps(),3);
  db.exec("DROP TRIGGER stop");
  assert.deepEqual(repairTrading212HistoryEvents(db,"a"),{changed:3,verified:3});
  assert.equal(repairTrading212HistoryEvents(db).changed,0);
  assert.equal(gaps(),0);
  assert.equal(db.prepare("SELECT SUM(amount_czk) n FROM transactions").get().n,8);
  assert.equal(db.prepare("SELECT SUM(quantity) n FROM transactions").get().n,6);
  assert.deepEqual(db.prepare("SELECT raw_json FROM transactions ORDER BY rowid").all().map(r=>r.raw_json),events.map(e=>e.raw_json));
  assert.deepEqual(db.prepare("SELECT quality FROM snapshots ORDER BY rowid").all().map(x=>x.quality),["verified","partial"]);
  const report=readDistributionTaxEvidence(db,2026,"2026-03-31",true);
  assert.equal(report.counts.ordinary,0);
  assert.equal(report.counts.other,1);
  db.exec("DELETE FROM transactions WHERE id='a'");
  assert.equal(repairTrading212HistoryEvents(db).changed,1);
  assert.equal(gaps(),1);
  assert.equal(db.prepare("SELECT quantity FROM transactions WHERE id='b'").get().quantity,null);
});
