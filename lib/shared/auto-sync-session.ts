const SESSION_KEY = "financeos:last-auto-sync";
type SyncStorage = Pick<Storage, "getItem" | "setItem">;

/** Keep the cooldown in memory when the browser denies sessionStorage or
 * its writes fail. A storage exception must never prevent synchronization. */
export function createAutoSyncSession(getStorage: () => SyncStorage = () => window.sessionStorage) {
  let fallback: number | null = null;
  function read(now = Date.now()): number {
    let value = fallback;
    if (value === null) {
      try { value = Number(getStorage().getItem(SESSION_KEY) || "0"); }
      catch { value = 0; }
    }
    return Number.isFinite(value) && value >= 0 && value <= now ? value : 0;
  }
  function record(timestamp: number) {
    fallback = Number.isFinite(timestamp) && timestamp >= 0 ? timestamp : 0;
    try {
      getStorage().setItem(SESSION_KEY, String(fallback));
      fallback = null;
    } catch {
      // Retain the in-memory value even if reads still return an older value.
    }
  }
  return { read, record };
}
