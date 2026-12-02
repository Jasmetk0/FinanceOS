import test from "node:test";
import assert from "node:assert/strict";
import {parseHistoricalPriceCsv,autoHistoricalPriceColumn,historicalPriceColumnIndices,MAX_HISTORICAL_PRICE_CSV_SIZE} from "../lib/shared/historical-price-csv.ts";

test("CSV dialect and quoting preserve exact field boundaries",()=>{
 const csv=parseHistoricalPriceCsv('\uFEFFDate;Close;Note\r\n2026-01-02;12,34;"a; b, ""quoted""\nline"\r\n\r\n');
 assert.deepEqual(csv,{headers:["Date","Close","Note"],rows:[["2026-01-02","12,34",'a; b, "quoted"\nline']],delimiter:";"});
 assert.deepEqual(parseHistoricalPriceCsv('Date,Close\n2026-01-02,"12,34"').rows,[["2026-01-02","12,34"]]);
 assert.equal(parseHistoricalPriceCsv("Date\tClose\r2026-01-02\t12").delimiter,"\t");
 assert.deepEqual(parseHistoricalPriceCsv("Date,Close\n,\n2026-01-02,12").rows,[["",""],["2026-01-02","12"]]);
});

test("malformed framing, ambiguous dialects and duplicate normalized headers fail closed",()=>{
 for(const bad of [
  'Date,Close\n2026-01-02,"12',
  'Date,Close\n2026-01-02,1"2"',
  'Date,Close\n2026-01-02,"12"x',
  'Date,Close\n2026-01-02,12,34',
  'Date,Close\n2026-01-02',
  'Date,Close, close\n2026-01-02,12,13',
  'Price Date,price_date\n2026-01-02,12',
  'Date,\n2026-01-02,12',
  'Date;Close,Other\n2026-01-02;12,13',
  'Date,Close\n',
  'Date,Close\n2026-01-02,1\0',
  'Date,Close\n2026-01-02,1\uFFFD',
 ])assert.throws(()=>parseHistoricalPriceCsv(bad),undefined,bad);
 assert.throws(()=>parseHistoricalPriceCsv("x".repeat(MAX_HISTORICAL_PRICE_CSV_SIZE+1)));
 assert.throws(()=>parseHistoricalPriceCsv("Date,Close\n"+"2026-01-02,12\n".repeat(25001)));
 assert.equal(parseHistoricalPriceCsv("Date,Close\n"+"2026-01-02,12\n".repeat(25000)).rows.length,25000);
});

test("automatic mapping never guesses adjusted prices or resolves ambiguous alternatives",()=>{
 assert.equal(autoHistoricalPriceColumn(["Open","Adj Close","Close"],["close"]),"Close");
 assert.equal(autoHistoricalPriceColumn(["Adj Close","Close time"],["close"]),"");
 assert.equal(autoHistoricalPriceColumn(["Close","Closing Price"],["close","closing price"]),"");
 assert.equal(autoHistoricalPriceColumn(["PRICE_DATE","Close"],["price date"]),"PRICE_DATE");
 const headers=["Date","Close","Currency"];
 assert.deepEqual(historicalPriceColumnIndices(headers,"Date","Close",""),{dateIndex:0,closeIndex:1,currencyIndex:-1});
 assert.deepEqual(historicalPriceColumnIndices(headers,"Date","Close","Currency"),{dateIndex:0,closeIndex:1,currencyIndex:2});
 for(const columns of [["Date","Date",""],["Date","Close","Close"],["missing","Close",""],["Date","Close","missing"]])
  assert.equal(historicalPriceColumnIndices(headers,...columns),null);
});
