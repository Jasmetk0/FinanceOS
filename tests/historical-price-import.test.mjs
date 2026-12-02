import test from "node:test";
import assert from "node:assert/strict";
import {parseHistoricalPriceCsvClose,normalizeHistoricalPriceCurrency,prepareHistoricalPriceRows} from "../lib/shared/historical-price-import.ts";

test("explicit decimal separator never strips or guesses characters",()=>{
 assert.equal(parseHistoricalPriceCsvClose("1234.56","."),1234.56);
 assert.equal(parseHistoricalPriceCsvClose("1234,56",","),1234.56);
 assert.equal(parseHistoricalPriceCsvClose("0.001","."),0.001);
 assert.equal(parseHistoricalPriceCsvClose("1,234",","),1.234);
 for(const bad of ["1e3","1,234","1 234.56","$123","12%","12abc34","1.2.3","-1","0","Infinity","",null,123]){
  assert.ok(Number.isNaN(parseHistoricalPriceCsvClose(bad,".")),String(bad));
 }
 assert.ok(Number.isNaN(parseHistoricalPriceCsvClose("1.234",",")));
 assert.ok(Number.isNaN(parseHistoricalPriceCsvClose("1","?")));
});

test("currency normalization keeps pounds distinct from pence",()=>{
 assert.equal(normalizeHistoricalPriceCurrency("GBp"),"GBX");
 assert.equal(normalizeHistoricalPriceCurrency("gbx"),"GBX");
 assert.equal(normalizeHistoricalPriceCurrency("gbp"),"GBP");
 for(const bad of [true,123,"USD 1","$",{},null])assert.equal(normalizeHistoricalPriceCurrency(bad),null);
});

test("batch validation refuses coercion, collapses only identical daily evidence",()=>{
 const date="2026-01-02";
 const valid={date,close:12,currency:"GBp"};
 const result=prepareHistoricalPriceRows([valid,{...valid,currency:"GBX"},{date:"2026-01-02T10:00:00Z",close:12,currency:"GBX"},
   {date,close:true},{date,close:"12"},{date,close:[12]},null,{date:"2026-02-30",close:1},{date,close:2,currency:123},
   {date:"2026-01-03",close:2}],"CZK");
 assert.deepEqual(result,{rows:[{priceDate:date,close:12,currency:"GBX"},{priceDate:"2026-01-03",close:2,currency:"CZK"}],skipped:8,duplicates:2});
 assert.throws(()=>prepareHistoricalPriceRows([valid,{...valid,close:13}],"CZK"),/Conflicting historical prices for 2026-01-02/);
 assert.throws(()=>prepareHistoricalPriceRows([valid,{...valid,currency:"GBP"}],"CZK"),/Conflicting/);
 assert.throws(()=>prepareHistoricalPriceRows([valid],"invalid"),/Invalid default/);
});
