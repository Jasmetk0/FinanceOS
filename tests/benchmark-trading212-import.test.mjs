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
