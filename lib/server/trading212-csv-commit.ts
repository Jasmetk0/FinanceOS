import type {DatabaseSync} from "node:sqlite";

/** Only synchronous ledger/state mutations belong inside this boundary.
 * No fetch, FX lookup or other asynchronous work may run while it is open.
 * A savepoint also works inside an existing caller-owned transaction.
 */
export function commitTrading212LedgerBatch<T>(db:DatabaseSync,write:()=>T):T{
 db.exec("SAVEPOINT financeos_trading212_ledger_batch;");
 try{
  const result=write();
  if(result && typeof (result as {then?:unknown}).then==="function")
   throw new Error("Trading 212 ledger commit callback must be synchronous.");
  db.exec("RELEASE SAVEPOINT financeos_trading212_ledger_batch;");
  return result;
 }catch(error){
  db.exec("ROLLBACK TO SAVEPOINT financeos_trading212_ledger_batch;");
  db.exec("RELEASE SAVEPOINT financeos_trading212_ledger_batch;");
  throw error;
 }
}

// Keep the CSV-specific entry point used by the report ingestion.
export const commitTrading212Csv=commitTrading212LedgerBatch;
