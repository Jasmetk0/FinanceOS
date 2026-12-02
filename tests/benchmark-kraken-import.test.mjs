import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {createHash,createHmac} from "node:crypto";
import {expectedKraken} from "../scripts/benchmark-kraken-import.mjs";
const {fixtureResponse,secret}=createRequire(import.meta.url)("../scripts/benchmark-kraken-fixture.cjs");
function read(offset,phase){
 const path="/0/private/Ledgers",body=new URLSearchParams({nonce:"123",ofs:String(offset)});
 const digest=createHash("sha256").update("123"+body.toString()).digest();
 const sign=createHmac("sha512",Buffer.from(secret,"base64")).update(Buffer.concat([Buffer.from(path),digest])).digest("base64");
 return fixtureResponse(new URL("https://api.kraken.com"+path),"POST",new Headers({"API-Key":"synthetic-kraken-key","API-Sign":sign}),body,phase,"2026-12-01").result;
}
test("Kraken mock verifies signature and exposes malformed page/amount scenarios and independent valuation",()=>{
 assert.equal(read(0,"valid").count,4);assert.equal(Object.keys(read(2,"valid").ledger).length,2);
 assert.deepEqual(read(2,"malformed").ledger,{});assert.equal(read(2,"bad-amount").ledger.W1.amount,"");
 assert.throws(()=>fixtureResponse(new URL("https://api.kraken.com/0/private/Ledgers"),"POST",new Headers(),null,"valid","2026-12-01"));
 const e=expectedKraken("2026-12-01");assert.equal(e.cash,598*25);assert.equal(e.invested,0.0089*50000*25);assert.equal(e.total,e.cash+e.invested);
});
