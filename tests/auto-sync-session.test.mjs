import test from "node:test";
import assert from "node:assert/strict";
import { createAutoSyncSession } from "../lib/shared/auto-sync-session.ts";

test("denied session storage keeps the cooldown and explicit retry in memory", () => {
  const session = createAutoSyncSession(() => { throw new Error("storage denied"); });
  assert.equal(session.read(1_000), 0);
  assert.doesNotThrow(() => session.record(1_000));
  assert.equal(session.read(2_000), 1_000);
  session.record(0);
  assert.equal(session.read(2_000), 0);
});

test("failed writes do not revive the stale value still returned by storage", () => {
  let stored = "500", failing = true;
  const session = createAutoSyncSession(() => ({
    getItem: () => stored,
    setItem: (_key, value) => { if (failing) throw new Error("quota"); stored = value; },
  }));
  session.record(1_000);
  assert.equal(session.read(2_000), 1_000);
  session.record(0);
  assert.equal(session.read(2_000), 0);
  failing = false;
  session.record(1_500);
  assert.equal(stored, "1500");
  assert.equal(session.read(2_000), 1_500);
});

test("invalid or future timestamps cannot suppress synchronization indefinitely", () => {
  let value = "NaN";
  const session = createAutoSyncSession(() => ({
    getItem: () => value,
    setItem: (_key, next) => { value = next; },
  }));
  for (const invalid of ["NaN", "Infinity", "-1", "2001", "not-a-number"]) {
    value = invalid;
    assert.equal(session.read(2_000), 0, invalid);
  }
  value = "1000";
  assert.equal(session.read(2_000), 1_000);
});
