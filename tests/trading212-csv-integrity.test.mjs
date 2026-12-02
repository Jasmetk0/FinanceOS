import test from "node:test";
import assert from "node:assert/strict";
import {parseTrading212Csv,normalizeTrading212CsvUtc,validateTrading212CashIdentities} from "../lib/shared/trading212-csv-integrity.ts";
test("strict CSV preserves quoted fields, BOM, newlines and escaped quotes",()=>{
 const rows=parseTrading212Csv('\uFEFFAction,ID,Note\r\nDeposit,a,"one,\ntwo ""quoted"""\r\n');
 assert.deepEqual(rows,[{Action:"Deposit",ID:"a",Note:'one,\ntwo "quoted"'}]);
 assert.deepEqual(parseTrading212Csv("Action,ID\n"),[]);
 for(const text of ['Action,ID\nDeposit,"a','Action,ID\nDeposit,a,extra','Action,ID\nDeposit','Action,id,ID\nDeposit,a,b','Action,ID\nDeposit,"a"bad','Action,ID\nDep"osit,a']){
  assert.throws(()=>parseTrading212Csv(text),/invalid row structure/);
 }
});
test("UTC dates do not depend on host timezone and reject calendar rollover",()=>{
 assert.equal(normalizeTrading212CsvUtc("2026-11-20 12:00:00"),"2026-11-20T12:00:00.000Z");
 assert.equal(normalizeTrading212CsvUtc("2026-11-20T13:00:00+01:00"),"2026-11-20T12:00:00.000Z");
 assert.equal(normalizeTrading212CsvUtc("2024-02-29 12:00:00"),"2024-02-29T12:00:00.000Z");
 for(const value of ["","2026-02-30 12:00:00","2026-01-01 24:00:00","2026-01-01","nonsense"])assert.equal(normalizeTrading212CsvUtc(value),null);
});
test("cash preflight allows identical replay but rejects conflicting or invalid rows",()=>{
 const valid={id:"a",occurredAt:"2026-11-20T12:00:00.000Z",currency:"CZK",amount:100,kind:"deposit",category:"external_deposit"};
 assert.doesNotThrow(()=>validateTrading212CashIdentities([valid,{...valid},{...valid,id:"b"}]));
 for(const changed of [{amount:200},{currency:"EUR"},{occurredAt:"2026-11-21T12:00:00.000Z"},{kind:"withdrawal"}]){
  assert.throws(()=>validateTrading212CashIdentities([valid,{...valid,...changed}]),/conflicting cash identities/);
 }
 for(const changed of [{id:" "},{amount:NaN},{currency:"?"},{occurredAt:"bad"}]){
  assert.throws(()=>validateTrading212CashIdentities([{...valid,...changed}]),/invalid recognized cash movement/);
 }
});

test("current Time (UTC) header and replacement-character timezone repair preserve UTC",()=>{
 const [r]=parseTrading212Csv("Action,ID,Time (UTC),Currency (Total)\nDeposit,a,2026-11-20 12:00:00\uFFFD:00,CZK");
 assert.equal(r["Currency (Total)"],"CZK");
 assert.equal(normalizeTrading212CsvUtc(r["Time (UTC)"]),"2026-11-20T12:00:00.000Z");
});
