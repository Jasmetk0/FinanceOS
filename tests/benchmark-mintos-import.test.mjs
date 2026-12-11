import test from "node:test";
import assert from "node:assert/strict";
import {mintosFixture,expectedMintos} from "../scripts/benchmark-mintos-import.mjs";
test("Mintos replay fixture has independently consistent balance and capital identity",()=>{
 const input=mintosFixture("2026-12-01"),e=expectedMintos("2026-12-01");
 assert.equal(input.historyCoverage,"complete-from-inception");
 assert.equal(input.rows.length,12);assert.equal(new Set(input.rows.map(r=>r.externalId)).size,12);
 let cash=0;for(const row of input.rows){cash+=row.amount;assert.equal(row.balance,cash);}
 assert.equal(cash,e.cash);assert.equal(e.cash+e.principal,e.total);assert.equal(e.capital+e.reward+e.profit,e.total);
});
