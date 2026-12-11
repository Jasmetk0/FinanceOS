import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {createHash,createHmac} from "node:crypto";
import {expectedKraken} from "../scripts/benchmark-kraken-import.mjs";
const {fixtureResponse,secret}=createRequire(import.meta.url)("../scripts/benchmark-kraken-fixture.cjs");
function read(cursor,phase,path="/0/private/Ledgers"){
 const body=new URLSearchParams({nonce:"123",with_cursor:"true"});
 if(path.endsWith("/TradesHistory"))body.set("limit","50");
 if(cursor!==null)body.set("cursor",cursor);
 const digest=createHash("sha256").update("123"+body.toString()).digest();
 const sign=createHmac("sha512",Buffer.from(secret,"base64")).update(Buffer.concat([Buffer.from(path),digest])).digest("base64");
 return fixtureResponse(new URL("https://api.kraken.com"+path),"POST",new Headers({"API-Key":"synthetic-kraken-key","API-Sign":sign}),body,phase,"2026-12-01").result;
}
test("Kraken mock verifies signature and exposes malformed page/amount scenarios and independent valuation",()=>{
 assert.equal(read(null,"valid").count,null);assert.equal(read(null,"valid").cursor.next,"ledger-next");
 assert.equal(Object.keys(read("ledger-next","valid").ledger).length,2);assert.equal(read("ledger-next","valid").cursor.next,null);
 assert.deepEqual(read("ledger-next","malformed").ledger,{});assert.equal(read("ledger-next","malformed").cursor.next,"ledger-more");
 assert.equal(read("ledger-next","bad-amount").ledger.W1.amount,"");
 assert.equal(read(null,"valid","/0/private/TradesHistory").count,0);
 assert.equal(read(null,"bad-trade","/0/private/TradesHistory").trades.T1.vol,"invalid");
 assert.equal(read(null,"bad-balance","/0/private/BalanceEx").XXBT.balance,"not-a-number");
 assert.equal(read(null,"missing-market","/0/private/BalanceEx").UNLISTED.balance,"1");
 assert.equal(read(null,"snapshot-write-failure","/0/private/BalanceEx").ZEUR.balance,"700");
 assert.deepEqual(fixtureResponse(new URL("https://api.kraken.com/0/public/Ticker?pair=XBTEUR"),"GET",new Headers(),null,"bad-ticker","2026-12-01").result.XXBTZEUR.c,[]);
 assert.throws(()=>fixtureResponse(new URL("https://api.kraken.com/0/private/Ledgers"),"POST",new Headers(),null,"valid","2026-12-01"));
 const e=expectedKraken("2026-12-01");assert.equal(e.cash,598*25);assert.equal(e.invested,0.0089*50000*25);assert.equal(e.total,e.cash+e.invested);
});
