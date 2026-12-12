import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {findExistingTrading212CashTransaction,hasTrading212CashIdentityEvidence} from "../lib/server/trading212-cash-match.ts";

const time="2026-11-20T12:00:00Z";
const deposit={kind:"deposit",category:"cash_in_external"};
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE transactions(
 id TEXT PRIMARY KEY,provider TEXT,account_id TEXT,external_id TEXT,kind TEXT,
 occurred_at TEXT,amount REAL,currency TEXT,amount_czk REAL,raw_json TEXT
 )`);
 const insert=db.prepare("INSERT INTO transactions VALUES(?,?,?,?,?,?,?,?,?,?)");
 const add=(id,{account="a",provider="trading212",external="cash:"+id,kind="deposit",at=time,amount=100,currency="EUR",czk=2500,raw="{}"}={})=>
  insert.run(id,provider,account,external,kind,at,amount,currency,czk,raw);
 const match=(id,options={})=>findExistingTrading212CashTransaction(db,options.account??"a",id,options.classification??deposit,options.at??time,options.amount??100,options.currency??"EUR",Object.hasOwn(options,"czk")?options.czk:2500);
 const claim=(row,id)=>db.prepare("UPDATE transactions SET raw_json=? WHERE id=?").run(JSON.stringify({financeOsCardExport:{csvId:id}}),row);
 const snapshot=()=>db.prepare("SELECT * FROM transactions ORDER BY id").all();
 return {db,add,match,claim,snapshot};
}

test("actual SQLite matcher keeps distinct CSV identities and replay stable after new candidates arrive",t=>{
 const s=fixture(t);
 s.add("a1",{at:"2026-11-20T09:00:00Z"});
 assert.equal(s.match("csv-a").id,"a1");
 s.claim("a1","csv-a");
 assert.equal(s.match("csv-b"),null);
 s.add("a2");
 assert.equal(s.match("csv-a").id,"a1","replay must not migrate the existing claim");
 assert.equal(s.match("csv-b").id,"a2");
 s.claim("a2","csv-b");
 assert.equal(s.match("csv-a").id,"a1");
 assert.equal(s.match("csv-b").id,"a2");
 const before=s.snapshot();
 assert.equal(s.match("csv-c"),null);
 assert.deepEqual(s.snapshot(),before,"matcher must not mutate evidence");
 assert.equal(s.db.prepare("SELECT SUM(amount_czk) AS n FROM transactions").get().n,5000);
});

test("ambiguous native candidates cannot be rescued by a unique CZK value",t=>{
 const s=fixture(t);
 s.add("first",{at:"2026-11-20T11:50:00Z",czk:2500});
 s.add("second",{at:"2026-11-20T12:10:00Z",czk:2505});
 assert.equal(s.match("csv"),null);
 assert.equal(s.match("first").id,"first","exact provider reference still takes precedence");
});

test("previous CSV claim conflicts with a later exact API identity or duplicate claim",t=>{
 const s=fixture(t);
 s.add("older");s.claim("older","csv-id");
 s.add("exact",{external:"cash:csv-id"});
 assert.equal(s.match("csv-id"),null,"do not silently choose conflicting evidence");
 s.claim("exact","csv-id");
 assert.equal(s.match("csv-id"),null);
 assert.equal(s.match("new-id"),null);
});

test("account, provider, time, kind and CSV-only rows remain isolated",t=>{
 const s=fixture(t);
 s.add("other-account",{account:"b"});
 s.add("other-provider",{provider:"manual"});
 s.add("csv-only",{external:"card-export:csv-only"});
 s.add("too-old",{at:"2026-11-17T12:00:00Z"});
 s.add("withdraw",{kind:"withdrawal",amount:-100,czk:-2500});
 s.add("invalid-raw",{raw:"not-json"});
 assert.equal(s.match("csv-id"),null);
 assert.equal(s.match("csv-id",{account:"b"}).id,"other-account");
 assert.equal(s.match(""),null);
});

test("CZK fallback is available only when native candidates are absent, and cannot overwrite a claim",t=>{
 const s=fixture(t);
 s.add("legacy",{currency:"CZK",amount:2500,czk:2500});
 assert.equal(s.match("csv-legacy").id,"legacy");
 s.claim("legacy","csv-legacy");
 assert.equal(s.match("different"),null);
 assert.equal(s.match("csv-legacy").id,"legacy");
});

test("conflicting identity remains evidence even when outside approximate match window",t=>{
 const s=fixture(t);
 s.add("older",{at:"2025-01-01T12:00:00Z"});
 s.claim("older","csv-id");
 s.add("exact",{external:"cash:csv-id",at:"2025-02-01T12:00:00Z",amount:999});
 s.add("invalid",{raw:"not-json"});
 s.add("csv-only",{external:"card-export:only"});
 assert.equal(s.match("csv-id"),null);
 assert.equal(hasTrading212CashIdentityEvidence(s.db,"a","csv-id"),true);
 assert.equal(hasTrading212CashIdentityEvidence(s.db,"b","csv-id"),false);
 assert.equal(hasTrading212CashIdentityEvidence(s.db,"a","only"),false);
 assert.equal(hasTrading212CashIdentityEvidence(s.db,"a","missing"),false);
 assert.equal(hasTrading212CashIdentityEvidence(s.db,"a",""),false);
});

test("internal transfer classification can match a coarse deposit or withdrawal only within the same account",t=>{
 const s=fixture(t),classification={kind:"transfer",category:"internal_transfer:cfd"};
 s.add("other",{account:"b",kind:"withdrawal",amount:-100,czk:-2500});
 s.add("deposit");
 assert.equal(s.match("csv-transfer",{classification}).id,"deposit");
 s.claim("deposit","csv-transfer");
 assert.equal(s.match("csv-transfer",{classification,account:"b"}),null);
 assert.equal(s.match("csv-transfer",{classification,account:"b",amount:-100,czk:-2500}).id,"other");
 assert.equal(s.match("different",{classification}),null);
});

test("provider ID cannot overwrite conflicting direction, time, amount or another transaction stream",t=>{
  const s=fixture(t);
  s.add("dep");
  assert.equal(s.match("dep",{amount:100.01}),null);
  assert.equal(s.match("dep",{at:"2025-01-01T12:00:00Z"}),null);
  assert.equal(s.match("dep",{currency:"USD"}),null);
  assert.equal(s.match("dep",{amount:-100,classification:{kind:"income",category:"card_cashback"}}),null);
  s.claim("dep","claimed");
  assert.equal(s.match("claimed",{amount:150}),null);
  assert.equal(s.match("claimed").id,"dep");
  s.add("noise",{account:"c",external:"order:noise",kind:"income"});
  assert.equal(s.match("new",{account:"c",classification:{kind:"income",category:"card_cashback"}}),null);
});
