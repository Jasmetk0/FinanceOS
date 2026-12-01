import test from "node:test";
import assert from "node:assert/strict";
import {buildMaskedInstrumentDirectory,filterMaskedInstruments} from "../lib/shared/masked-instruments.ts";
test("explicit projection discards all financial and account data, deduplicates by exact ID and sorts by symbol",()=>{
 const rows=[
 {assetId:"b",symbol:"ZZZ",name:"Z",assetClass:"stock",valueCzk:900000,quantity:8,accountName:"secret",pnlCzk:-50},
 {assetId:"a",symbol:"AAA",name:"A",assetClass:"etf",valueCzk:2,provider:"private"},
 {assetId:"b",symbol:"ZZZ",name:"Z",assetClass:"stock",valueCzk:1},
 {assetId:"c",symbol:"AAA",name:"A",assetClass:"etf",valueCzk:1},
 ];
 const result=buildMaskedInstrumentDirectory(rows);
 assert.deepEqual(result.map(x=>x.assetId),["a","c","b"]);
 assert.deepEqual(result,buildMaskedInstrumentDirectory([...rows].reverse()));
 for(const row of result)assert.deepEqual(Object.keys(row).sort(),["assetClass","assetId","name","symbol"]);
 assert.deepEqual(filterMaskedInstruments(result,"aaa","etf").map(x=>x.assetId),["a","c"]);
 assert.deepEqual(filterMaskedInstruments(result,"secret","all"),[]);
 assert.deepEqual(filterMaskedInstruments(result,"aaa","stock"),[]);
});
