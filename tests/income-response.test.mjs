import test from "node:test";
import assert from "node:assert/strict";
import {parseDividendInstrumentResponse,parseIncomeCalendarResponse,parseIncomeYtdResponse} from "../lib/shared/income-response.ts";
import {incomeYtdWindows} from "../lib/shared/income-ytd.ts";
const asOf="2024-02-29",month="2024-02";
const row={provider:"trading212",bucket:"dividend",knownCzk:-50,knownCount:1,missingCount:0};
const undated={provider:"kraken",bucket:"interest",count:2};
const calendar={asOf,month,rows:[{...row,date:"2024-02-29"}],unassignedDates:[undated]};
const ytd={asOf,windows:incomeYtdWindows(asOf),rows:[{...row,period:"previous",month:"2023-02"},{...row,period:"current",month:"2024-02"}],unassignedDates:[undated]};
test("valid signed, zero, missing and empty income evidence is preserved",()=>{
 assert.deepEqual(parseIncomeCalendarResponse(calendar,asOf,month),calendar);
 assert.deepEqual(parseIncomeYtdResponse(ytd,asOf),ytd);
 for(const [knownCzk,knownCount,missingCount] of [[0,1,0],[0,0,1],[-20,1,2]]){
  assert.ok(parseIncomeCalendarResponse({...calendar,rows:[{...calendar.rows[0],knownCzk,knownCount,missingCount}]},asOf,month));
 }
 assert.ok(parseIncomeYtdResponse({...ytd,rows:[],unassignedDates:[]},asOf));
});
test("calendar rejects malformed, duplicated or out-of-period groups",()=>{
 for(const patch of [{date:"2024-02-30"},{date:"2024-03-01"},{date:"2024-01-31"},{bucket:"reward"},{provider:""},{knownCzk:null},{knownCzk:"25"},{knownCzk:Infinity},{knownCount:-1},{missingCount:0.5},{knownCount:0,missingCount:1},{knownCzk:0,knownCount:0,missingCount:0},{knownCount:Number.MAX_SAFE_INTEGER,missingCount:1}]){
  assert.equal(parseIncomeCalendarResponse({...calendar,rows:[{...calendar.rows[0],...patch}]},asOf,month),null,JSON.stringify(patch));
 }
 assert.equal(parseIncomeCalendarResponse({...calendar,rows:[...calendar.rows,...calendar.rows]},asOf,month),null);
 assert.equal(parseIncomeCalendarResponse({...calendar,month:"2024-01"},asOf,month),null);
 assert.equal(parseIncomeCalendarResponse({...calendar,rows:[{...calendar.rows[0],date:"2024-02-29"}],asOf:"2024-02-15"},"2024-02-15",month),null);
});
test("YTD rejects swapped or false windows, duplicate or wrong-period rows and unknown buckets",()=>{
 for(const windows of [[...ytd.windows].reverse(),[{...ytd.windows[0],through:"2023-02-27"},ytd.windows[1]],[],null]){
  assert.equal(parseIncomeYtdResponse({...ytd,windows},asOf),null);
 }
 for(const patch of [{period:"other"},{month:"2024-02"},{month:"2023-03"},{month:"2023-00"},{bucket:"other"},{knownCzk:null}]){
  assert.equal(parseIncomeYtdResponse({...ytd,rows:[{...ytd.rows[0],...patch}]},asOf),null);
 }
 assert.equal(parseIncomeYtdResponse({...ytd,rows:[...ytd.rows,ytd.rows[0]]},asOf),null);
});
test("unknown-date evidence must be positive, unique and in scope",()=>{
 for(const entries of [[{...undated,count:0}],[{...undated,count:-1}],[{...undated,count:"2"}],[undated,undated],null]){
  assert.equal(parseIncomeCalendarResponse({...calendar,unassignedDates:entries},asOf,month),null);
  assert.equal(parseIncomeYtdResponse({...ytd,unassignedDates:entries},asOf),null);
 }
 assert.equal(parseIncomeCalendarResponse({...calendar,unassignedDates:[{...undated,bucket:"reward"}]},asOf,month),null);
 assert.ok(parseIncomeYtdResponse({...ytd,unassignedDates:[{...undated,bucket:"reward"}]},asOf));
 assert.equal(parseIncomeYtdResponse(null,asOf),null);
});

const instrument={assetId:"exact-1",symbol:"SAME",name:"One",provider:"trading212",knownCzk:-50,knownCount:1,missingCount:0,latestDate:"2023-03-01"};
const dividendDetail={asOf,rows:[instrument,{...instrument,provider:"other",knownCzk:0},{...instrument,assetId:"exact-2",name:"Two",knownCzk:0,knownCount:0,missingCount:1},{...instrument,assetId:null,symbol:null,name:null,latestDate:asOf}],unassignedDates:[{provider:"trading212",bucket:"dividend",count:2}]};
test("dividend response preserves exact identity, signed corrections, genuine zero, missing and unidentified amounts",()=>{
 assert.deepEqual(parseDividendInstrumentResponse(dividendDetail,asOf),dividendDetail);
 assert.deepEqual(parseDividendInstrumentResponse({asOf,rows:[],unassignedDates:[]},asOf),{asOf,rows:[],unassignedDates:[]});
});
test("dividend response rejects bad dates, amounts, identity metadata and duplicate provider groups",()=>{
 for(const patch of [{latestDate:"2023-02-28"},{latestDate:"2024-03-01"},{latestDate:"2024-02-30"},{knownCzk:null},{knownCzk:"0"},{knownCzk:Infinity},{knownCount:-1},{missingCount:0.5},{knownCount:0,missingCount:0},{knownCount:0,missingCount:1},{assetId:""},{assetId:null},{assetId:42},{symbol:null},{name:2},{provider:""}]){
  assert.equal(parseDividendInstrumentResponse({...dividendDetail,rows:[{...instrument,...patch}]},asOf),null,JSON.stringify(patch));
 }
 for(const rows of [[instrument,instrument],[instrument,{...instrument,provider:"other",name:"Conflicting"}],[dividendDetail.rows[3],dividendDetail.rows[3]]]){
  assert.equal(parseDividendInstrumentResponse({...dividendDetail,rows},asOf),null);
 }
});
test("dividend response rejects wrong period and malformed undated evidence",()=>{
 for(const entries of [[{provider:"trading212",bucket:"interest",count:1}],[{provider:"trading212",bucket:"dividend",count:0}],[...dividendDetail.unassignedDates,...dividendDetail.unassignedDates],null]){
  assert.equal(parseDividendInstrumentResponse({...dividendDetail,unassignedDates:entries},asOf),null);
 }
 assert.equal(parseDividendInstrumentResponse(dividendDetail,"2024-02-28"),null);
 assert.equal(parseDividendInstrumentResponse(null,asOf),null);
});
