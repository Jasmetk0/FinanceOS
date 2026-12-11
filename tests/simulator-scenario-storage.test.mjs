import test from "node:test";
import assert from "node:assert/strict";
import { SIMULATOR_DEFAULTS } from "../lib/simulator/engine.ts";
import { SCENARIO_LIBRARY_KEY, addNamedScenario } from "../lib/simulator/scenarios.ts";
import {
  SCENARIO_LIBRARY_EVENT, readScenarioLibrarySnapshot, serverScenarioLibrarySnapshot,
  parseScenarioLibrarySnapshot, saveScenarioLibrarySnapshot, subscribeScenarioLibrary,
} from "../lib/simulator/scenario-library-store.ts";

function record(id) {
  return { id, name: "Scénář " + id, createdAt: "2026-12-11T00:00:00.000Z",
    updatedAt: "2026-12-11T00:00:00.000Z",
    scenario: { inputs: { ...SIMULATOR_DEFAULTS }, unknown: "years", events: [], rules: [], startAge: 22 } };
}
const library = (...ids) => ({ version: 3, records: ids.map(record) });

function browser(t, entries = []) {
  const values = new Map(entries);
  const target = new EventTarget();
  target.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const old = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { value: target, configurable: true, writable: true });
  t.after(() => old ? Object.defineProperty(globalThis, "window", old) : delete globalThis.window);
  return { values, target };
}

test("unreadable or damaged libraries cannot be replaced by an ordinary save", t => {
  const { values, target } = browser(t);
  for (const corrupt of ["{broken", "", " ", '{"version":99,"records":[]}']) {
    values.set(SCENARIO_LIBRARY_KEY, corrupt);
    const snapshot = readScenarioLibrarySnapshot();
    assert.throws(() => parseScenarioLibrarySnapshot(snapshot));
    assert.throws(() => saveScenarioLibrarySnapshot(snapshot, library("new")));
    assert.equal(values.get(SCENARIO_LIBRARY_KEY), corrupt);
  }
  Object.defineProperty(target, "localStorage", { get() { throw new Error("blocked"); } });
  const denied = readScenarioLibrarySnapshot();
  assert.throws(() => parseScenarioLibrarySnapshot(denied), /nepovolil/);
  assert.throws(() => saveScenarioLibrarySnapshot(denied, library("new")), /nepovolil/);
});

test("stale tabs cannot discard newer saved scenarios", t => {
  const { values } = browser(t, [[SCENARIO_LIBRARY_KEY, JSON.stringify(library("one"))]]);
  const first = readScenarioLibrarySnapshot();
  const next = addNamedScenario(parseScenarioLibrarySnapshot(first), record("three"));
  const newer = JSON.stringify(library("one", "two"));
  values.set(SCENARIO_LIBRARY_KEY, newer);
  assert.throws(() => saveScenarioLibrarySnapshot(first, next), /jiné kartě/);
  assert.equal(values.get(SCENARIO_LIBRARY_KEY), newer);
  const current = readScenarioLibrarySnapshot();
  saveScenarioLibrarySnapshot(current, addNamedScenario(parseScenarioLibrarySnapshot(current), record("three")));
  assert.deepEqual(JSON.parse(values.get(SCENARIO_LIBRARY_KEY)).records.map(r => r.id), ["one", "two", "three"]);
});

test("legacy migration preserves the imported scenario and rejects a changed legacy revision", t => {
  const legacyKey = "financeos-financial-simulator-v2";
  const legacy = JSON.stringify({ version: 2, ...record("legacy").scenario });
  const { values } = browser(t, [[legacyKey, legacy]]);
  const first = readScenarioLibrarySnapshot();
  const imported = parseScenarioLibrarySnapshot(first);
  assert.equal(imported.records[0].id, "legacy-v2");
  const changed = JSON.stringify({ version: 2, ...record("legacy").scenario, startAge: 30 });
  values.set(legacyKey, changed);
  assert.throws(() => saveScenarioLibrarySnapshot(first, addNamedScenario(imported, record("new"))), /jiné kartě/);
  assert.equal(values.has(SCENARIO_LIBRARY_KEY), false);
  const current = readScenarioLibrarySnapshot();
  saveScenarioLibrarySnapshot(current, addNamedScenario(parseScenarioLibrarySnapshot(current), record("new")));
  assert.equal(JSON.parse(values.get(SCENARIO_LIBRARY_KEY)).records.length, 2);
  assert.equal(values.get(legacyKey), changed);
  values.set(legacyKey, "broken old copy");
  assert.equal(parseScenarioLibrarySnapshot(readScenarioLibrarySnapshot()).records.length, 2);
});

test("failed persistence leaves stored data and subscribers unchanged", t => {
  const initial = JSON.stringify(library("one"));
  const { values, target } = browser(t, [[SCENARIO_LIBRARY_KEY, initial]]);
  let notifications = 0;
  const unsubscribe = subscribeScenarioLibrary(() => notifications++);
  target.localStorage.setItem = () => { throw new Error("quota exceeded"); };
  const expected = readScenarioLibrarySnapshot();
  assert.throws(() => saveScenarioLibrarySnapshot(expected, library("one", "two")), /quota/);
  assert.equal(values.get(SCENARIO_LIBRARY_KEY), initial);
  assert.equal(notifications, 0);
  unsubscribe();
});

test("subscriptions observe relevant tabs and local saves, and unsubscribe cleanly", t => {
  const { target } = browser(t);
  let notifications = 0;
  const unsubscribe = subscribeScenarioLibrary(() => notifications++);
  const changed = key => {
    const event = new Event("storage");
    Object.defineProperty(event, "key", { value: key });
    target.dispatchEvent(event);
  };
  changed("unrelated");
  assert.equal(notifications, 0);
  for (const key of [SCENARIO_LIBRARY_KEY, "financeos-financial-simulator-v2", "financeos-financial-simulator-v1", null]) changed(key);
  assert.equal(notifications, 4);
  saveScenarioLibrarySnapshot(readScenarioLibrarySnapshot(), library("one"));
  assert.equal(notifications, 5);
  unsubscribe();
  changed(SCENARIO_LIBRARY_KEY);
  target.dispatchEvent(new Event(SCENARIO_LIBRARY_EVENT));
  assert.equal(notifications, 5);
});

test("server snapshot cannot be mistaken for an editable empty library", () => {
  assert.throws(() => parseScenarioLibrarySnapshot(serverScenarioLibrarySnapshot()), /načítá/);
});
