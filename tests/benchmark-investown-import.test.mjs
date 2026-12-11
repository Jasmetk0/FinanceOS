import { createRequire } from "node:module";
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

test("isolated mapped-import FX fixture supplies fixed EUR and USD rates only", async () => {
  const { fixtureResponse } = createRequire(import.meta.url)("../scripts/benchmark-investown-fixture.cjs");
  const daily = await fixtureResponse(new URL("https://www.cnb.cz/daily.txt"), "2026-12-01").text();
  assert.ok(daily.includes("EUR|25"));
  assert.ok(daily.includes("USD|20"));
  const history = await fixtureResponse(new URL("https://www.cnb.cz/year.txt?year=2026"), "2026-12-01").text();
  assert.ok(history.includes("01.12.2026|25|20"));
  assert.ok(history.includes("30.11.2026|24|19"));
  const yearBoundary = await fixtureResponse(new URL("https://www.cnb.cz/year.txt?year=2025"), "2026-01-01").text();
  assert.ok(yearBoundary.includes("31.12.2025|24|19"));
  assert.throws(() => fixtureResponse(new URL("https://example.com/daily.txt"), "2026-12-01"));
});
