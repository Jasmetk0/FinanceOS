import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readTransactionPage, normalizeTransactionQuery } from "../lib/server/transaction-history.mjs";

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE accounts(id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE assets(id TEXT PRIMARY KEY, symbol TEXT, name TEXT);
    CREATE TABLE transactions(id TEXT PRIMARY KEY, account_id TEXT, asset_id TEXT,
      provider TEXT, external_id TEXT, kind TEXT, occurred_at TEXT, currency TEXT,
      amount REAL, amount_czk REAL, quantity REAL, price REAL, fee REAL,
      note TEXT, category TEXT, source_label TEXT, flow_scope TEXT, transfer_value_czk REAL);
    INSERT INTO accounts VALUES ('a','Český účet'),('b','Kraken');
    INSERT INTO assets VALUES ('asset','VWCE','Vanguard');
  `);
  const insert = db.prepare(`INSERT INTO transactions VALUES
    (?, ?, 'asset', ?, ?, ?, ?, 'CZK', ?, ?, NULL,NULL,NULL,?,?,NULL,?,NULL)`);
  db.exec("BEGIN;");
  for (let i=0; i<5101; i++) {
    insert.run("tx"+String(i).padStart(5,"0"),"a","trading212",String(i),"buy",
      "2026-01-01T10:00:00Z",10,10,null,null,"not_applicable");
  }
  insert.run("ancient","b","kraken","old","deposit","2022-01-01T23:59:59-05:00",100,100,"ŽLUŤOUČKÝ %_","funding","external");
  insert.run("unknown","a","trading212","u","withdrawal","2022-01-02T00:00:00Z",20,null,"unknown",null,"unclassified");
  insert.run("reward","a","trading212","r","deposit","2022-01-03T00:00:00Z",1,1,null,"card_cashback","external");
  insert.run("internal","a","trading212","i","withdrawal","2022-01-04T00:00:00Z",10,-10,null,null,"internal");
  db.exec("COMMIT;");
  return db;
}

test("all ledger rows are counted but only 60 are returned, including history beyond 5000", t => {
  const db=fixture(t);
  const p=readTransactionPage(db,{});
  assert.equal(p.total,5105); assert.equal(p.matched,5105); assert.equal(p.rows.length,60);
  assert.equal(p.pages,86); assert.equal(p.missingFx,1); assert.equal(p.unresolved,1);
  const last=readTransactionPage(db,{page:"999999"});
  assert.equal(last.page,86); assert.equal(last.rows.at(-1).id,"ancient");
  assert.deepEqual(p.providers,["kraken","trading212"]);
  const second=readTransactionPage(db,{page:"2"});
  assert.equal(new Set([...p.rows,...second.rows].map(r=>r.id)).size,120);
});

test("Czech Unicode search is case insensitive, literal and spans all records",t=>{
  const db=fixture(t);
  for (const q of ["žluťoučký","%_"]) {
    const p=readTransactionPage(db,{q});
    assert.equal(p.matched,1); assert.equal(p.rows[0].id,"ancient");
  }
  assert.equal(readTransactionPage(db,{q:"' OR 1=1 --"}).matched,0);
  assert.equal(readTransactionPage(db,{q:"český účet"}).matched,5104);
});

test("filters retain source date, provider, kind and flow semantics across the ledger",t=>{
  const db=fixture(t);
  assert.equal(readTransactionPage(db,{from:"2022-01-01",to:"2022-01-01",provider:"kraken",kind:"deposit"}).rows[0].id,"ancient");
  assert.deepEqual(readTransactionPage(db,{flow:"internal"}).rows.map(r=>r.id),["internal"]);
  assert.deepEqual(readTransactionPage(db,{flow:"rewards"}).rows.map(r=>r.id),["reward"]);
  assert.deepEqual(readTransactionPage(db,{flow:"unresolved"}).rows.map(r=>r.id),["unknown"]);
  assert.equal(readTransactionPage(db,{flow:"own_capital"}).matched,2);
  assert.equal(readTransactionPage(db,{from:"2023-01-01",to:"2022-01-01"}).matched,0);
});

test("CZK sort uses absolute known amounts and keeps unknown values last",t=>{
  const db=fixture(t);
  assert.equal(readTransactionPage(db,{sort:"czk-desc"}).rows[0].id,"ancient");
  assert.equal(readTransactionPage(db,{sort:"czk-asc"}).rows[0].id,"reward");
  for (const sort of ["czk-desc","czk-asc"]) {
    assert.equal(readTransactionPage(db,{sort,page:"86"}).rows.at(-1).id,"unknown");
  }
});

test("invalid, duplicate or unsafe parameters cannot become SQL or unbounded offsets",t=>{
  const db=fixture(t);
  assert.deepEqual(normalizeTransactionQuery({page:"-1",sort:"constructor",flow:"__proto__",from:"2026-02-30",q:["a","b"]}),
    {q:"",provider:"all",kind:"all",flow:"all",sort:"newest",from:"",to:"",page:1});
  assert.equal(readTransactionPage(db,{provider:"' OR 1=1 --"}).matched,0);
  const empty=readTransactionPage(db,{q:"no such match",page:"99"});
  assert.equal(empty.page,1); assert.equal(empty.pages,1); assert.deepEqual(empty.rows,[]);
});
