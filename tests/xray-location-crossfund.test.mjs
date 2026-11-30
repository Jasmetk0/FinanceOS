import test from "node:test";
import assert from "node:assert/strict";
import {calculateXRay} from "../lib/xray/engine.ts";
import {calculateIssuerLocations} from "../lib/xray/issuer-location-exposure.ts";
const date="2026-10-14",a="IE00B5BMR087",b="IE00B3YLTY66",c="IE00BK5BQT80",stock="US5949181045";
const source="iShares official holdings (253743, positive market value; "+date+")";
const h=(symbol,assetClass,valueCzk,isin)=>({id:symbol,symbol,name:symbol,assetClass,valueCzk,isin,canonicalKey:null,quantity:1,provider:"trading212",accountName:"Invest"});
const row=(fundIsin,fundSymbol,weightPct,extras={})=>({fundIsin,fundSymbol,weightPct,securitySymbol:"MSFT",securityName:"Microsoft",securityIsin:stock,kind:"stock",asOf:date,source,...extras});
const holdings=[h("SXR8","etf",1000,a),h("SPYI","etf",2000,b),h("VWCE","etf",500,c),h("MSFT","stock",100,stock)];
const sourceRows=[row(a,"SXR8",20,{issuerLocation:"United States"}),row(b,"SPYI",10,{source:"State Street official daily SPYI XLSX; "+date}),row(c,"VWCE",20,{source:"Vanguard EU official GPX holdings; "+date,securityIsin:null,securitySedol:"2588173"})];
const run=(rows=sourceRows,hs=holdings)=>calculateIssuerLocations(calculateXRay(hs,rows),rows);
test("exact ISIN same date transfer and direct evidence conserve full value; SEDOL alone not enough",()=>{
 const d=run();assert.equal(d.issuerCzk,200);assert.equal(d.linkedFundCzk,200);assert.equal(d.directCzk,100);
 assert.equal(d.knownCzk,500);assert.equal(d.unknownCzk,3100);
 assert.equal(d.locations[0].valueCzk,500);assert.equal(d.attestedIsins,1);
});
test("different holdings dates prevent cross fund transfer",()=>{
 const rows=sourceRows.map(r=>r.fundIsin===b?{...r,asOf:"2026-10-13"}:r);
 assert.equal(run(rows).linkedFundCzk,0);
});
test("conflicting donor labels block transfer but retain original issuer allocations",()=>{
 const rows=[...sourceRows,row("IE00B4L5Y983","IWDA",10,{issuerLocation:"Canada"})];
 const d=run(rows,[...holdings,h("IWDA","etf",1000,"IE00B4L5Y983")]);
 assert.equal(d.issuerCzk,300);assert.equal(d.linkedFundCzk,0);assert.equal(d.directCzk,0);assert.equal(d.blockedIsins,1);
});
test("unheld donor, manual target, and missing donor location cannot extend coverage",()=>{
 assert.equal(run(sourceRows,holdings.filter(h=>h.isin!==a)).directCzk,0);
 assert.equal(run(sourceRows.map(r=>r.fundIsin===b?{...r,source:"manual"}:r)).linkedFundCzk,0);
 assert.equal(run(sourceRows.map(r=>r.fundIsin===a?{...r,issuerLocation:null}:r)).knownCzk,0);
});
