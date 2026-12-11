import { parseScenarioLibrary, SCENARIO_LIBRARY_KEY, type ScenarioLibrary } from "./scenarios.ts";

export const SCENARIO_LIBRARY_EVENT = "financeos:simulator-scenarios";
const LOADING = "!loading";
const UNAVAILABLE = "!unavailable";
const LEGACY_KEYS = ["financeos-financial-simulator-v2", "financeos-financial-simulator-v1"] as const;

/** A primitive snapshot stays stable between reads and includes the legacy
 * revision only until a version 3 library exists. Never treat denied storage
 * as an empty library that ordinary edits are allowed to replace. */
export function readScenarioLibrarySnapshot(): string {
  if (typeof window === "undefined") return LOADING;
  try {
    const storage = window.localStorage;
    const current = storage.getItem(SCENARIO_LIBRARY_KEY);
    const legacy = current === null ? storage.getItem(LEGACY_KEYS[0]) ?? storage.getItem(LEGACY_KEYS[1]) : null;
    return JSON.stringify([current, legacy]);
  } catch {
    return UNAVAILABLE;
  }
}

export function serverScenarioLibrarySnapshot(): string {
  return LOADING;
}

export function parseScenarioLibrarySnapshot(snapshot: string): ScenarioLibrary {
  if (snapshot === LOADING) throw new Error("Knihovna se ještě načítá.");
  if (snapshot === UNAVAILABLE) throw new Error("Prohlížeč nepovolil načtení knihovny scénářů.");
  const parts: unknown = JSON.parse(snapshot);
  if (!Array.isArray(parts) || parts.length !== 2 ||
      parts.some(value => value !== null && (typeof value !== "string" || !value.trim()))) {
    throw new RangeError("Uložená knihovna scénářů je neplatná.");
  }
  return parseScenarioLibrary(parts[0] as string | null, parts[1] as string | null);
}

export function subscribeScenarioLibrary(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SCENARIO_LIBRARY_KEY ||
        LEGACY_KEYS.some(key => key === event.key)) callback();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(SCENARIO_LIBRARY_EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(SCENARIO_LIBRARY_EVENT, callback);
  };
}

export function refreshScenarioLibrary() {
  window.dispatchEvent(new Event(SCENARIO_LIBRARY_EVENT));
}

/** Best-effort stale-edit check, not an atomic transaction between tabs.
 * Validate the previous copy as well as the next copy so an ordinary save
 * cannot erase damaged or unreadable data. Storage failures propagate. */
export function saveScenarioLibrarySnapshot(expected: string, next: ScenarioLibrary) {
  const serialized = JSON.stringify(next);
  parseScenarioLibrary(serialized, null);
  const actual = readScenarioLibrarySnapshot();
  if (actual !== expected) {
    refreshScenarioLibrary();
    throw new Error("Knihovna se změnila v jiné kartě. Zkontroluj aktuální scénáře a zopakuj akci.");
  }
  parseScenarioLibrarySnapshot(actual);
  window.localStorage.setItem(SCENARIO_LIBRARY_KEY, serialized);
  refreshScenarioLibrary();
}
