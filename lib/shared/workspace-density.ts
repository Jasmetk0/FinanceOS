export type WorkspaceDensity = "comfortable" | "compact";
export const DENSITY_KEY = "financeos.workspace.density.v1";
const EVENT = "financeos:workspace-density";
let fallback: WorkspaceDensity = "comfortable";
let sessionOnly = false;

export function normalizeDensity(value: unknown): WorkspaceDensity {
  return value === "compact" ? "compact" : "comfortable";
}
export function serverDensity(): WorkspaceDensity {
  return "comfortable";
}
export function readDensity(): WorkspaceDensity {
  if (typeof window === "undefined") return serverDensity();
  if (sessionOnly) return fallback;
  try { return normalizeDensity(window.localStorage.getItem(DENSITY_KEY)); }
  catch { return fallback; }
}
export function subscribeDensity(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === DENSITY_KEY || event.key === null) { sessionOnly = false; callback(); }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(EVENT, callback);
  };
}
export function writeDensity(value: WorkspaceDensity) {
  fallback = normalizeDensity(value);
  try { window.localStorage.setItem(DENSITY_KEY, fallback); sessionOnly = false; }
  catch { sessionOnly = true; }
  window.dispatchEvent(new Event(EVENT));
}
