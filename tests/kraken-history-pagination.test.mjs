import test from "node:test";
import assert from "node:assert/strict";
import { collectKrakenHistory, requiresKrakenDeepAudit, KRAKEN_HISTORY_AUDIT_VERSION } from "../lib/shared/kraken-history-pagination.ts";

function collect(pages, options = {}) {
  const requested = [];
  const result = collectKrakenHistory({
    field: "trades", stopAtKnownPage: false, known: () => false, ...options,
    read: async cursor => {
      requested.push(cursor);
      assert.ok(Object.hasOwn(pages, cursor ?? "first"), "Unexpected cursor");
      return pages[cursor ?? "first"];
    },
  });
  return { result, requested };
}

test("cursor exhaustion, not count or short pages, completes history", async () => {
  for (const field of ["trades", "ledger"]) {
    const { result, requested } = collect({
      first: { count: 0, [field]: { a: {} }, cursor: { next: "second" } },
      second: { count: null, [field]: { b: {} }, cursor: { next: "third" } },
      third: { count: 999, [field]: { c: {} } },
    }, { field });
    const data = await result;
    assert.deepEqual(requested, [null, "second", "third"]);
    assert.deepEqual(data.entries.map(([id]) => id), ["a", "b", "c"]);
    assert.equal(data.complete, true);
    assert.equal(data.providerCount, null);
    assert.equal(data.receivedCount, 3);
    assert.equal(data.pagesScanned, 3);
  }
  for (const cursor of [undefined, null, {}, { next: null }]) {
    const { result } = collect({ first: { trades: {}, cursor } });
    assert.equal((await result).complete, true);
  }
});

test("full scans include known pages; incremental cutoffs never claim completeness", async () => {
  const pages = {
    first: { trades: { fresh: {} }, cursor: { next: "older" } },
    older: { trades: { known: {} } },
  };
  const known = rows => rows.every(([id]) => id === "known");
  const full = await collect(pages, { known }).result;
  assert.equal(full.complete, true);
  assert.deepEqual(full.entries.map(([id]) => id), ["fresh", "known"]);
  const incremental = await collect(pages, { known, stopAtKnownPage: true }).result;
  assert.equal(incremental.complete, false);
  assert.equal(incremental.providerCount, null);
  assert.equal(incremental.receivedCount, 2);
  assert.deepEqual(incremental.entries.map(([id]) => id), ["fresh"]);
});

test("reject malformed pages, entries, cursors, duplicates and nonprogress", async () => {
  for (const first of [
    null, {}, { trades: [] }, { trades: { a: null } }, { trades: { " ": {} } },
    { trades: {}, cursor: [] }, { trades: {}, cursor: "opaque" },
    { trades: { a: {} }, cursor: { next: 1 } },
    { trades: { a: {} }, cursor: { next: "" } },
    { trades: { a: {} }, cursor: { next: " " } },
    { trades: {}, cursor: { next: "next" } },
    { trades: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [String(i), {}])) },
  ]) await assert.rejects(collect({ first }).result);
  await assert.rejects(collect({
    first: { trades: { a: {} }, cursor: { next: "next" } },
    next: { trades: { a: {} } },
  }).result, /repeated Kraken history entry/);
  await assert.rejects(collect({
    first: { trades: { a: {} }, cursor: { next: "next" } },
    next: { trades: { b: {} }, cursor: { next: "next" } },
  }).result, /Repeated Kraken history cursor/);
  await assert.rejects(collect({
    first: { trades: { a: {} }, cursor: { next: "second" } },
    second: { trades: { b: {} }, cursor: { next: "third" } },
    third: { trades: { c: {} }, cursor: { next: "second" } },
  }).result, /Repeated Kraken history cursor/);
});

test("bounded scans fail without claiming completeness", async () => {
  const { result, requested } = collect({
    first: { trades: { a: {} }, cursor: { next: "second" } },
    second: { trades: { b: {} }, cursor: { next: "third" } },
  }, { maxPages: 2 });
  await assert.rejects(result, /page limit exceeded/);
  assert.deepEqual(requested, [null, "second"]);
  for (const maxPages of [0, -1, 1.5, 10_001, Infinity]) {
    await assert.rejects(collect({}, { maxPages }).result, /Invalid Kraken history page limit/);
  }
});

test("count-based and expired checkpoints require a new full cursor audit", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  const recent = new Date(now - 60_000).toISOString();
  for (const audit of [
    null, {}, { lastDeepAuditAt: recent }, { lastDeepAuditAt: recent, lastDeepAuditVersion: 1 },
    { lastDeepAuditAt: "invalid", lastDeepAuditVersion: KRAKEN_HISTORY_AUDIT_VERSION },
    { lastDeepAuditAt: new Date(now + 1).toISOString(), lastDeepAuditVersion: KRAKEN_HISTORY_AUDIT_VERSION },
    { lastDeepAuditAt: new Date(now - 7 * 86400_000).toISOString(), lastDeepAuditVersion: KRAKEN_HISTORY_AUDIT_VERSION },
  ]) assert.equal(requiresKrakenDeepAudit(audit, now), true);
  assert.equal(requiresKrakenDeepAudit({
    lastDeepAuditAt: recent, lastDeepAuditVersion: KRAKEN_HISTORY_AUDIT_VERSION,
  }, now), false);
});
