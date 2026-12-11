import type { DatabaseSync } from "node:sqlite";

/** Stage every request and FX conversion first. This synchronous boundary
 * commits balances, holdings, ledger evidence and the audit checkpoint together.
 * Savepoints also preserve an existing caller-owned transaction.
 */
export function commitKrakenSync<T>(db: DatabaseSync, write: () => T): T {
  db.exec("SAVEPOINT financeos_kraken_sync");
  try {
    const result = write();
    if (result && typeof (result as { then?: unknown }).then === "function") {
      throw Error("Kraken sync commit callback must be synchronous.");
    }
    db.exec("RELEASE financeos_kraken_sync");
    return result;
  } catch (error) {
    db.exec("ROLLBACK TO financeos_kraken_sync");
    db.exec("RELEASE financeos_kraken_sync");
    throw error;
  }
}
