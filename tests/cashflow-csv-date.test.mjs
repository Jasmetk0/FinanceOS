import test from "node:test";
import assert from "node:assert/strict";
import { parseCashFlowCsvDate, cashFlowDateInterpretationChanged } from "../lib/shared/cashflow-csv-date.ts";

test("explicit Czech date order precedes native month-first parsing", () => {
  const dmy = new Date(parseCashFlowCsvDate("1.2.2026", "day-first"));
  assert.equal(dmy.getFullYear(), 2026);
  assert.equal(dmy.getMonth(), 1);
  assert.equal(dmy.getDate(), 1);
  const mdy = new Date(parseCashFlowCsvDate("1/2/2026", "month-first"));
  assert.equal(mdy.getMonth(), 0);
  assert.equal(mdy.getDate(), 2);
  assert.equal(cashFlowDateInterpretationChanged("1.2.2026", "day-first"), true);
  assert.equal(cashFlowDateInterpretationChanged("1/2/2026", "month-first"), false);
});

test("valid ISO dates and explicit instants retain previous import identities", () => {
  for (const value of ["2026-02-01", "2026-02-01T10:20:30Z", "2026-02-01T10:20:30.123+01:00", "2026-02-01 10:20:30"]) {
    assert.equal(parseCashFlowCsvDate(value), new Date(value).toISOString(), value);
    assert.equal(parseCashFlowCsvDate(value, "month-first"), new Date(value).toISOString(), value);
  }
});

test("unambiguous old Czech fallback dates retain local noon and dedup identity in different zones", t => {
  const previousZone = process.env.TZ;
  t.after(() => previousZone === undefined ? delete process.env.TZ : process.env.TZ = previousZone);
  for (const zone of ["UTC", "Europe/Prague", "America/New_York"]) {
    process.env.TZ = zone;
    for (const value of ["31.12.2026", "31/12/2026", "31-12-2026"]) {
      assert.equal(parseCashFlowCsvDate(value), new Date(2026, 11, 31, 12, 0, 0).toISOString(), zone + ": " + value);
      assert.equal(cashFlowDateInterpretationChanged(value, "day-first"), false);
    }
    assert.equal(parseCashFlowCsvDate("31.12.2026 10:15:30"), new Date(2026, 11, 31, 10, 15, 30).toISOString());
    assert.equal(parseCashFlowCsvDate("2.2.2026"), new Date("2.2.2026").toISOString());
    assert.equal(parseCashFlowCsvDate("2026-02-01"), "2026-02-01T00:00:00.000Z");
  }
});

test("invalid calendar days and times are omitted rather than normalized", () => {
  for (const value of ["31.2.2026", "2026-02-31", "2026-02-31T12:00:00Z", "29.2.2025",
    "0.12.2026", "1.13.2026", "31.4.2026", "31.12.2026 24:00", "31.12.2026 12:60",
    "31.12.2026 12:00:60", "2026-12-31T24:00:00Z", "2026-12-31T12:00:00+24:00",
    "31/12.2026", "", "not a date", null, 0]) {
    assert.equal(parseCashFlowCsvDate(value), null, String(value));
  }
  assert.ok(parseCashFlowCsvDate("29.2.2024"));
  assert.equal(parseCashFlowCsvDate("12/31/2026", "day-first"), null);
  assert.ok(parseCashFlowCsvDate("12/31/2026", "month-first"));
});

test("nonexistent local daylight-saving times do not move a transaction to another time", t => {
  const previousZone = process.env.TZ;
  process.env.TZ = "Europe/Prague";
  t.after(() => previousZone === undefined ? delete process.env.TZ : process.env.TZ = previousZone);
  assert.equal(parseCashFlowCsvDate("29.3.2026 02:30"), null);
  assert.equal(parseCashFlowCsvDate("2026-03-29T02:30:00"), null);
  assert.equal(parseCashFlowCsvDate("2026-03-29T02:30:00+01:00"), "2026-03-29T01:30:00.000Z");
});
