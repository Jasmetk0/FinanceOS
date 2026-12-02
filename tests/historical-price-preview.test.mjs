import test from "node:test";
import assert from "node:assert/strict";
import {parseHistoricalPriceCsv} from "../lib/shared/historical-price-csv.ts";
import {prepareHistoricalPriceRows} from "../lib/shared/historical-price-import.ts";
import {previewHistoricalPriceImport} from "../lib/shared/historical-price-preview.ts";
const settings={dateColumn:"Date",closeColumn:"Close",currencyColumn:"Currency",decimalSeparator:",",defaultCurrency:"CZK"};
test("preview reports exact normalized batch, duplicates and invalid record reasons",()=>{
 const csv=parseHistoricalPriceCsv("Date;Close;Currency\n3.1.2026;12,5;GBp\n2026-01-03;12,5;GBX\n2026-01-01;2;\n2026-02-30;1e3;bad code\n2026-01-02;0;USD");
 const snapshot=JSON.stringify(csv);
 const result=previewHistoricalPriceImport(csv,settings);
 assert.equal(JSON.stringify(csv),snapshot);
 assert.deepEqual([result.total,result.unique,result.duplicates,result.invalid],[5,2,1,2]);
 assert.deepEqual([result.invalidDates,result.invalidPrices,result.invalidCurrencies],[1,2,1]);
 assert.deepEqual(result.invalidExamples,[{record:4,reasons:["datum","cena","měna"]},{record:5,reasons:["cena"]}]);
 assert.deepEqual([result.firstDate,result.lastDate,result.currencies],["2026-01-01","2026-01-03",["CZK","GBX"]]);
 const server=prepareHistoricalPriceRows(result.rows,result.defaultCurrency);
 assert.equal(server.duplicates,result.duplicates);
 assert.deepEqual([...server.rows].sort((a,b)=>a.priceDate.localeCompare(b.priceDate)),result.sample);
});
test("conflicts and invalid mapping cannot produce an approvable preview",()=>{
 const csv=parseHistoricalPriceCsv("Date;Close;Currency\n2026-01-01;2;GBP\n2026-01-01;3;GBP");
 assert.throws(()=>previewHistoricalPriceImport(csv,settings),/Conflicting historical prices/);
 assert.throws(()=>previewHistoricalPriceImport(csv,{...settings,closeColumn:"Date"}),/odlišné/);
 assert.throws(()=>previewHistoricalPriceImport(csv,{...settings,defaultCurrency:"bad code"}),/měna/);
 const invalid=previewHistoricalPriceImport(parseHistoricalPriceCsv("Date;Close;Currency\nbad;0;CZK"),settings);
 assert.equal(invalid.unique,0);assert.equal(invalid.firstDate,null);assert.deepEqual(invalid.rows,[]);
});
