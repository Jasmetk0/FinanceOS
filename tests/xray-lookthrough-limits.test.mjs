import test from "node:test";
import assert from "node:assert/strict";
import {calculateXRay} from "../lib/xray/engine.ts";
import {calculateXRayConcentration} from "../lib/xray/concentration.ts";
import {evaluateLookthroughLimits,normalizeLookthroughLimits,parseLookthroughLimits} from "../lib/xray/lookthrough-limits.ts";
const key="stock|isin:US5949181045";
const other="stock|isin:US67066G1040";
const absent="stock|isin:US88160R1014";
const limit=(maxWeightPct,keyValue=key)=>({key:keyValue,label:"Example",maxWeightPct});
const h=(id,symbol,assetClass,valueCzk,isin=null)=>({id,symbol,name:symbol,assetClass,valueCzk,isin,quantity:1,canonicalKey:null,provider:"trading212",accountName:"Test"});
function sample(){
 const fund="IE00BK5BQT80";
 const rows=[{fundIsin:fund,fundSymbol:"ETF",securitySymbol:"MSFT",securityIsin:"US5949181045",securityName:"MSFT",weightPct:20,kind:"stock",asOf:"2026-11-29",source:"fixture"},
 {fundIsin:fund,fundSymbol:"ETF",securitySymbol:"WEAK",securityIsin:null,securityName:"Weak",weightPct:10,kind:"stock",asOf:"2026-11-29",source:"fixture"}];
 return calculateXRayConcentration(calculateXRay([h("a","MSFT","stock",100,"US5949181045"),h("b","NVDA","stock",100,"US67066G1040"),h("c","ETF","etf",800,fund)],rows));
}
test("combine direct and ETF exact ISIN with full denominator and preserve uncertainty",()=>{
 const d=evaluateLookthroughLimits(sample(),[limit(20),limit(40),limit(95)]);
 assert.equal(d.denominatorCzk,1000);
 assert.equal(d.uncertainCzk,640);
 assert.deepEqual(d.checks.map(r=>[r.directCzk,r.viaCzk,r.knownPct,r.possiblePct,r.status]),[[100,160,26,90,"over-recorded"],[100,160,26,90,"uncertain"],[100,160,26,90,"within-snapshot"]]);
});
test("missing exact ISIN is not assumed to be safe when unresolved allocation could contain it",()=>{
 const d=evaluateLookthroughLimits(sample(),[limit(5,absent)]);
 assert.equal(d.checks[0].matched,false);assert.equal(d.checks[0].knownPct,0);assert.equal(d.checks[0].status,"uncertain");
});
test("proxy contributes only to uncertainty, not confirmed exposure; SEDOL remains potentially matching",()=>{
 const p=(key,kind,withoutProxyCzk,proxyCzk,directCzk=0)=>({key,kind,withoutProxyCzk,proxyCzk,directCzk,includingProxyCzk:withoutProxyCzk+proxyCzk});
 const d=evaluateLookthroughLimits({denominatorCzk:1000,unresolvedCzk:100,proxyCzk:200,positions:[p(key,"stock",200,200,100),p(other,"stock",300,0),p("stock|sedol:2588173","stock",100,0),p("crypto|BTC","crypto",100,0)]},[limit(25)]);
 assert.equal(d.uncertainCzk,400);assert.equal(d.checks[0].knownPct,20);assert.equal(d.checks[0].possiblePct,60);assert.equal(d.checks[0].status,"uncertain");
});
test("zero portfolio is unavailable, threshold equality is not a recorded breach",()=>{
 const empty=calculateXRayConcentration(calculateXRay([],[]));
 assert.equal(evaluateLookthroughLimits(empty,[limit(10)]).checks[0].status,"unavailable");
 assert.equal(evaluateLookthroughLimits(sample(),[limit(26)]).checks[0].status,"uncertain");
});
test("normalization refuses weak identity and invalid limits",()=>{
 assert.deepEqual(normalizeLookthroughLimits([limit(5),limit(7),limit(101,other),limit(4,"stock|ticker:MSFT")]),[limit(7)]);
 assert.throws(()=>parseLookthroughLimits("bad"),/nelze bezpečně načíst/);
});
