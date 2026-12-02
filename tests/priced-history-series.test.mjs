import test from "node:test";
import assert from "node:assert/strict";
import {buildPricedHistorySeries} from "../lib/shared/priced-history-series.ts";
test("partial series distinguishes no valuation, carried prices, exact prices and known unpriced balances",()=>{
 const dates=["2026-01-01","2026-01-02","2026-01-03","2026-01-04","2026-01-05"];
 const events=new Map([["a",[{date:dates[1],delta:2},{date:dates[4],delta:-2}]],["b",[{date:dates[1],delta:1}]]]);
 const prices=new Map([["a",new Map([[dates[1],10],[dates[3],12]])],["b",new Map([[dates[3],5]])]]);
 const rows=buildPricedHistorySeries(dates,events,prices);
 assert.deepEqual(rows.map(r=>[r.valueCzk,r.pricedAssets,r.exactPricedAssets,r.carriedPricedAssets,r.unpricedAssets]),[
  [null,0,0,0,0],[20,1,1,0,1],[20,1,0,1,1],[29,2,2,0,0],[5,1,0,1,0]
 ]);
});
test("no fabricated zero for empty or overflowing valuations",()=>{
 const date="2026-01-01";
 assert.equal(buildPricedHistorySeries([date],new Map(),new Map())[0].valueCzk,null);
 const rows=buildPricedHistorySeries([date],new Map([["a",[{date,delta:1e308}]]]),new Map([["a",new Map([[date,10]])]]));
 assert.equal(rows[0].valueCzk,null);assert.equal(rows[0].unpricedAssets,1);
});

import {parseHistoricalPriceDate,parseHistoricalPriceCsvDate} from "../lib/shared/historical-price-date.ts";
test("price date parsing preserves valid calendar days and rejects rollover and ambiguous input",()=>{
 assert.equal(parseHistoricalPriceDate("2024-02-29"),"2024-02-29");
 assert.equal(parseHistoricalPriceCsvDate(" 4. 3. 2026 "),"2026-03-04");
 assert.equal(parseHistoricalPriceCsvDate("13.12.2026"),"2026-12-13");
 for(const bad of ["2026-02-29","2026-02-30","31.4.2026","29.2.2026","04/03/2026","4-3-2026","2026-2-3","2026","2026-01-01T24:00:00Z","2026-02-30T12:00:00Z","2026-01-01T12:00:00",null,0,{}]){
  assert.equal(parseHistoricalPriceCsvDate(bad),null,String(bad));
  assert.equal(parseHistoricalPriceDate(bad),null,String(bad));
 }
 assert.equal(parseHistoricalPriceDate("2026-01-02T00:30:00+01:00"),"2026-01-01");
 assert.equal(parseHistoricalPriceDate("2026-01-01T12:00:00.000Z"),"2026-01-01");
 assert.equal(parseHistoricalPriceDate("4.3.2026"),null);
});
