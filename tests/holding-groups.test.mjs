import test from "node:test";
import assert from "node:assert/strict";
import {groupHoldings,sliceHoldingGroups} from "../lib/shared/holding-groups.ts";
const rows=[
 {id:"1",provider:"a",assetClass:"etf",valueCzk:100,pnlCzk:10},
 {id:"2",provider:"b",assetClass:"stock",valueCzk:70,pnlCzk:-5},
 {id:"3",provider:"a",assetClass:"stock",valueCzk:-20,pnlCzk:null},
 {id:"4",provider:"b",assetClass:"etf",valueCzk:30,pnlCzk:2},
];
test("groups preserve identities, input order within group and signed totals",()=>{
 const groups=groupHoldings(rows,"provider");
 assert.deepEqual(groups.map(g=>g.rows.map(r=>r.id)),[["1","3"],["2","4"]]);
 assert.deepEqual(groups.map(g=>[g.valueCzk,g.positiveValueCzk,g.pnlCzk,g.unknownPnlCount]),[[80,100,null,1],[100,100,-3,0]]);
 assert.equal(groups.reduce((sum,g)=>sum+g.valueCzk,0),180);
 assert.deepEqual(rows.map(r=>r.id),["1","2","3","4"]);
});
test("asset class groups, unknown P/L and flat mode",()=>{
 const groups=groupHoldings(rows,"assetClass");
 assert.deepEqual(groups.map(g=>[g.key,g.count,g.pnlCzk]),[["etf",2,12],["stock",2,null]]);
 assert.equal(groupHoldings(rows,"none")[0].pnlCzk,null);
 assert.deepEqual(groupHoldings([],"provider"),[]);
 const invalid=[{...rows[0],pnlCzk:NaN}];
 assert.equal(groupHoldings(invalid,"provider")[0].pnlCzk,null);
});
test("global page budget preserves full-group subtotals and never duplicates rows",()=>{
 const groups=groupHoldings(rows,"provider");
 assert.deepEqual(sliceHoldingGroups(groups,1).map(g=>[g.count,g.rows.length,g.valueCzk]),[[2,1,80]]);
 assert.deepEqual(sliceHoldingGroups(groups,3).map(g=>g.rows.map(r=>r.id)),[["1","3"],["2"]]);
 assert.deepEqual(sliceHoldingGroups(groups,0),[]);
 assert.deepEqual(sliceHoldingGroups(groups,99),groups);
});
test("large groups respect bounded row rendering",()=>{
 const data=Array.from({length:50000},(_,i)=>({...rows[i%4],id:String(i)}));
 const groups=groupHoldings(data,"provider");
 const visible=sliceHoldingGroups(groups,30);
 assert.equal(visible.reduce((sum,g)=>sum+g.rows.length,0),30);
 assert.equal(groups.reduce((sum,g)=>sum+g.count,0),50000);
});
