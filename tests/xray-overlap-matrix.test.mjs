import test from "node:test";
import assert from "node:assert/strict";
import {overlapMatrix,pairEvidence,filterOverlapPairs} from "../lib/xray/overlap-matrix.ts";
const fund=(isin,knownIdentityCzk)=>({isin,symbol:isin,valueCzk:100,knownIdentityCzk,knownIdentityPct:knownIdentityCzk,notComparableCzk:100-knownIdentityCzk,asOf:null,source:null});
const a=fund("A",80),b=fund("B",60),c=fund("C",0);
const ab={left:a,right:b,sharedIdentities:2,commonWeightPct:25,sharedStocks:[{leftFundPct:20,rightFundPct:5},{leftFundPct:20,rightFundPct:20}]};
const ac={left:a,right:c,sharedIdentities:0,commonWeightPct:0,sharedStocks:[]};
const bc={left:b,right:c,sharedIdentities:0,commonWeightPct:0,sharedStocks:[]};
const view={funds:[a,b,c],pairs:[ab,ac,bc]};
test("directional shared weights differ from symmetric minimum-weight overlap",()=>{
 assert.deepEqual(pairEvidence(ab),{leftSharedPct:40,rightSharedPct:25,status:"matched"});
 assert.equal(ab.commonWeightPct,25);
 assert.equal(pairEvidence(ac).status,"unavailable");
 assert.equal(pairEvidence({...ab,sharedIdentities:0,sharedStocks:[]}).status,"no-match");
});
test("matrix is symmetric; diagonal and missing pair are distinct",()=>{
 const m=overlapMatrix(view);
 assert.equal(m.rows[0].cells[0].diagonal,true);
 assert.strictEqual(m.rows[0].cells[1].pair,ab);
 assert.strictEqual(m.rows[1].cells[0].pair,ab);
 assert.strictEqual(m.rows[0].cells[2].pair,ac);
 assert.equal(overlapMatrix({...view,pairs:[]}).rows[0].cells[1].pair,null);
});
test("matrix caps rendered cells at 144 while keeping omissions visible",()=>{
 const m=overlapMatrix({funds:Array.from({length:50},(_,i)=>fund(String(i),0)),pairs:[]},100);
 assert.equal(m.rows.length,12);assert.equal(m.rows[0].cells.length,12);assert.equal(m.omittedCount,38);
});
test("focus filter retains exact fund identity and optional unavailable pairs",()=>{
 assert.deepEqual(filterOverlapPairs(view,"B",false),[ab]);
 assert.deepEqual(filterOverlapPairs(view,"B",true),[ab,bc]);
 assert.deepEqual(filterOverlapPairs(view,"C",false),[]);
 assert.deepEqual(filterOverlapPairs(view,"",true),[ab,ac,bc]);
});
