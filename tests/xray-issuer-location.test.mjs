import test from "node:test";
import assert from "node:assert/strict";
import {calculateXRay,validateXRayConstituents} from "../lib/xray/engine.ts";
import {calculateIssuerLocations} from "../lib/xray/issuer-location-exposure.ts";
import {normalizeIssuerLocation} from "../lib/xray/issuer-location.ts";
import {parseIsharesHoldingsCsv,ISHARES_FEEDS} from "../lib/xray/auto-ishares.ts";
const isin="IE00B5BMR087",date="2026-10-14",source="iShares official holdings (253743, positive market value; "+date+")";
const h=(id,assetClass,valueCzk,isin=null)=>({id,symbol:id,name:id,assetClass,valueCzk,isin,canonicalKey:null,quantity:1,provider:"trading212",accountName:"Invest"});
const row=(symbol,weight,location,extras={})=>({fundSymbol:"SXR8",fundIsin:isin,securitySymbol:symbol,securityIsin:null,securityName:symbol,kind:"stock",weightPct:weight,asOf:date,source,issuerLocation:location,...extras});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7);
test("full denominator retains direct holdings, crypto, unknown ETF and residual",()=>{
 const rows=[row("A",40,"United States"),row("B",20,"Japan"),row("C",10,null)];
 const r=calculateXRay([h("SXR8","etf",1000,isin),h("D","stock",100),h("BTC","crypto",100),h("VWCE","etf",300,"IE00BK5BQT80")],rows);
 const d=calculateIssuerLocations(r,rows);
 near(d.totalCzk,1500);near(d.knownCzk,600);near(d.unknownCzk,900);near(d.coveragePct,40);near(d.directUnknownCzk,200);
 assert.equal(d.locations[0].location,"United States");near(d.locations[0].valueCzk,400);
});
test("source mismatch or nonphysical data does not claim geography",()=>{
 const rows=[row("A",50,"Japan")],r=calculateXRay([h("SXR8","etf",1000,isin)],rows);
 near(calculateIssuerLocations(r,rows.map(x=>({...x,asOf:"2026-10-13"}))).knownCzk,0);
 near(calculateIssuerLocations(r,rows.map(x=>({...x,exposureBasis:"reference-index-proxy"}))).knownCzk,0);
});
test("legacy rows remain valid and unknown; invalid labels rejected",()=>{
 const rows=[row("A",50,undefined)];validateXRayConstituents(rows);
 near(calculateIssuerLocations(calculateXRay([h("SXR8","etf",1000,isin)],rows),rows).knownCzk,0);
 assert.equal(normalizeIssuerLocation("-"),null);
 assert.equal(normalizeIssuerLocation(" Japan "),"Japan");
 assert.throws(()=>validateXRayConstituents([row("A",50,"Japan\nUS")]));
 assert.throws(()=>validateXRayConstituents([row("A",50,"Japan",{kind:"other"})]));
});
test("iShares parser preserves literal Location and conflicting same ISIN clears classification",()=>{
 const feed=ISHARES_FEEDS.find(f=>f.isin===isin);
 const header='Fund Holdings as of,"14/Oct/2026"\nTicker,Name,Asset Class,Market Value,Exchange,Location,ISIN';
 const entries=Array.from({length:10},(_,i)=>["S"+i,"Security "+i,"Equity","100","EX","Japan",""]);
 entries[0]=["MSFT","Microsoft","Equity","100","NASDAQ","United States","US5949181045"];
 entries.push(["MSFT","Microsoft","Equity","100","EX","Canada","US5949181045"]);
 entries.push(["CASH","Cash","Cash","100","-","United States",""]);
 const parsed=parseIsharesHoldingsCsv([header,...entries.map(r=>r.join(","))].join("\n"),feed,"SXR8");
 assert.equal(parsed.find(r=>r.securityIsin==="US5949181045").issuerLocation,null);
 assert.equal(parsed.find(r=>r.securitySymbol==="S1").issuerLocation,"Japan");
 assert.equal(parsed.find(r=>r.kind==="other").issuerLocation,undefined);
});
