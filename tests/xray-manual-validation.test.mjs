import test from "node:test";
import assert from "node:assert/strict";
import {parseXRayCompositionCsv} from "../lib/xray/import.ts";
import {calculateXRay,validateXRayConstituents} from "../lib/xray/engine.ts";

const row={fundSymbol:"FUND",fundIsin:"IE00B5BMR087",securitySymbol:"AAPL",securityIsin:"US0378331005",securityName:"Apple",
 weightPct:100,kind:"stock",asOf:"2024-02-29",source:"Synthetic issuer"};
const holding={id:"fund",symbol:"FUND",name:"FUND",assetClass:"etf",isin:row.fundIsin,canonicalKey:null,
 quantity:1,valueCzk:1000,provider:"trading212",accountName:"Synthetic"};
const csv=(date,extraHeader="",extraValue="")=>
 "fund_symbol,fund_isin,security_symbol,security_name,weight_pct,kind,as_of"+extraHeader+"\n"+
 "FUND,IE00B5BMR087,AAPL,Apple,100,stock,"+date+extraValue+"\n";

test("duplicate recognized columns reject the entire manual CSV before any allocation",()=>{
 for(const [header,value] of [
  ["weight_pct","1"],["Weight Pct","1"],["weight-percent","1"],
  ["fund_isin","IE00B4L5Y983"],[" ETF ISIN ","IE00B4L5Y983"],
  ["as_of","2026-01-01"],["holdings-date","2026-01-01"],
 ]){
  assert.throws(()=>parseXRayCompositionCsv(csv("2024-02-29",","+header,","+value),"duplicate.csv"),/Duplicitní sloupec/);
 }
 const parsed=parseXRayCompositionCsv(csv("2024-02-29"),"valid.csv");
 assert.equal(parsed[0].weightPct,100);
 assert.equal(calculateXRay([holding],parsed).mappedCzk,1000);
});

test("calendar-invalid dates are rejected by CSV and direct stored-row validation",()=>{
 const original=JSON.stringify(row);
 for(const date of ["2026-02-31","2026-02-29","1900-02-29","2026-04-31","2026-00-01","2026-12-00","2026-13-01","2026-2-01"]){
  assert.throws(()=>parseXRayCompositionCsv(csv(date),"invalid-date.csv"),/Neplatné datum/);
  assert.throws(()=>validateXRayConstituents([{...row,asOf:date}]),/Neplatné datum/);
  assert.throws(()=>calculateXRay([holding],[{...row,asOf:date}]),/Neplatné datum/);
 }
 assert.equal(JSON.stringify(row),original);
});

test("valid leap days and deliberately absent legacy dates keep their existing meaning",()=>{
 for(const date of ["2000-02-29","2024-02-29","2026-12-31",""]){
  const parsed=parseXRayCompositionCsv(csv(date),"valid.csv");
  assert.equal(parsed[0].asOf,date);
  validateXRayConstituents([{...row,asOf:date}]);
  const result=calculateXRay([holding],parsed);
  assert.equal(result.mappedCzk,1000);
  assert.equal(result.funds[0].asOf,date||null);
 }
 const noDate=parseXRayCompositionCsv("fund_symbol,security_symbol,security_name,weight_pct,kind\nFUND,AAPL,Apple,100,stock\n","legacy.csv");
 assert.equal(noDate[0].asOf,"");
});
