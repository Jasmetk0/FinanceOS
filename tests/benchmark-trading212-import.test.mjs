import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const {fixtureResponse}=createRequire(import.meta.url)("../scripts/benchmark-trading212-fixture.cjs");
const auth="Basic "+Buffer.from("synthetic-key:synthetic-secret").toString("base64");
const request=(path,phase="valid")=>fixtureResponse(new URL("https://demo.trading212.com/api/v0"+path),"GET",auth,phase,"2026-12-01");
test("synthetic transport has explicit two-page terminal history and denies other credentials and hosts",()=>{
 const head=request("/equity/history/transactions?limit=50");
 assert.equal(head.items[0].amount,3000);assert.equal(head.nextPagePath,"/api/v0/equity/history/transactions?cursor=older");
 const tail=request("/equity/history/transactions?cursor=older");
 assert.equal(tail.nextPagePath,null);assert.equal(tail.items.length,3);assert.equal(tail.items[0].amount,-500);
 assert.equal(Object.hasOwn(request("/equity/history/transactions?cursor=older","malformed").items[0],"amount"),false);
 assert.throws(()=>fixtureResponse(new URL("https://live.trading212.com/api/v0/equity/account/summary"),"GET",auth,"valid","2026-12-01"));
 assert.throws(()=>fixtureResponse(new URL("https://demo.trading212.com/api/v0/equity/account/summary"),"GET","bad","valid","2026-12-01"));
 assert.throws(()=>request("/unexpected"));
});

test("synthetic signed CSV is available only in the reconciliation phase without broker credentials",async()=>{
 const reports=request("/equity/history/exports","csv-reconciliation");
 assert.equal(reports[0].reportId,847);
 assert.equal(reports[0].status,"Finished");
 const url=new URL(reports[0].downloadLink);
 const csv=fixtureResponse(url,"GET",null,"csv-reconciliation","2026-12-01");
 assert.equal(csv.status,200);
 const lines=(await csv.text()).split("\n");
 assert.equal(lines.length,6);
 assert.equal(lines.filter(line=>line.includes(",dep1,3000")).length,2);
 assert.ok(lines.some(line=>line.includes(",distinct-same-amount,3000")));
 assert.ok(lines.some(line=>line.includes(",csv-only,700")));
 assert.throws(()=>fixtureResponse(url,"GET",auth,"csv-reconciliation","2026-12-01"));
 assert.throws(()=>fixtureResponse(url,"GET",null,"valid","2026-12-01"));
});

test("malformed historical report contains a valid prefix followed by an invalid recognized cash movement",async()=>{
 const reports=request("/equity/history/exports","csv-malformed");
 const csv=fixtureResponse(new URL(reports[0].downloadLink),"GET",null,"csv-malformed","2026-12-01");
 const lines=(await csv.text()).split("\n");
 assert.equal(lines.length,3);
 assert.match(lines[1],/,preflight-must-not-insert,900$/);
 assert.match(lines[2],/,malformed-cash,$/);
});
