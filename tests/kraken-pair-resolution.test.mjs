import test from "node:test";
import assert from "node:assert/strict";
import {createKrakenPairResolver,normalizeKrakenAssetCode} from "../lib/shared/kraken-pair-resolution.ts";
test("exact Kraken pair identifiers and aliases resolve the same explicit base and quote",()=>{
 const resolve=createKrakenPairResolver({XXBTZEUR:{altname:"XBTEUR",wsname:"XBT/EUR",base:"XXBT",quote:"ZEUR"},XETHXXBT:{altname:"ETHXBT",wsname:"ETH/XBT",base:"XETH",quote:"XXBT"}});
 for(const key of ["XXBTZEUR","XBTEUR","XBT/EUR"]){const r=resolve(key);assert.equal(r.status,"resolved");assert.equal(r.baseRaw,"XXBT");assert.equal(r.quoteRaw,"ZEUR");}
 assert.equal(resolve("ETH/XBT").quoteRaw,"XXBT");
 for(const key of ["BTCUSD","UNKNOWN","xbt/eur","",null])assert.equal(resolve(key).status,"missing");
});
test("conflicting aliases and invalid metadata cannot fall back to another pair",()=>{
 const resolve=createKrakenPairResolver({a:{altname:"X",base:"BTC",quote:"EUR"},X:{base:"ETH",quote:"USD"},bad:{base:"BTC"},same:{base:"BTC",quote:"BTC"}});
 assert.equal(resolve("X").status,"ambiguous");assert.equal(resolve("bad").status,"invalid");assert.equal(resolve("same").status,"invalid");assert.equal(resolve("a").status,"resolved");
});
test("explicit legacy codes normalize without stripping genuine asset prefixes",()=>{
 for(const [raw,want] of [["XXBT","BTC"],["XBT.B","BTC"],["XETH","ETH"],["ZEUR","EUR"],["ZCAD","CAD"],["XAUT","XAUT"],["ZRX","ZRX"],["ZETA","ZETA"],["XCN","XCN"],["XRP","XRP"]])assert.equal(normalizeKrakenAssetCode(raw),want);
});
