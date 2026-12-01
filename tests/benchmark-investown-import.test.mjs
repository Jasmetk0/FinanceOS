import test from "node:test";
import assert from "node:assert/strict";
import {investownFixture,expectedInvestown} from "../scripts/benchmark-investown-import.mjs";
test("synthetic import fixture has independent literal accounting expectations",()=>{
 const input=investownFixture("2026-12-01"),e=expectedInvestown("2026-12-01");
 assert.equal(input.rows.length,13);assert.equal(new Set(input.rows.map(r=>r.externalId)).size,13);
 assert.equal(input.rows.reduce((s,r)=>s+r.amount,0),e.cash);
 assert.equal(e.cash+e.principal+e.reserved,e.total);
 assert.equal(e.capital+e.reward+e.profit,e.total);
 assert.ok(input.rows.every(r=>typeof r.amount==="number"&&r.sourceDate==="2026-12-01"));
});
