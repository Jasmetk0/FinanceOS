import type {DatabaseSync} from "node:sqlite";

/** Only synchronous ledger/state mutations belong inside this boundary.
 * No fetch, FX lookup or other asynchronous work may run while it is open.
 * A savepoint also works inside an existing caller-owned transaction.
 */
export function commitTrading212Csv<T>(db:DatabaseSync,write:()=>T):T{
 db.exec("SAVEPOINT financeos_csv_import;");
 try{
  const result=write();
  if(result && typeof (result as {then?:unknown}).then==="function")
   throw new Error("CSV commit callback must be synchronous.");
  db.exec("RELEASE SAVEPOINT financeos_csv_import;");
  return result;
 }catch(error){
  db.exec("ROLLBACK TO SAVEPOINT financeos_csv_import;");
  db.exec("RELEASE SAVEPOINT financeos_csv_import;");
  throw error;
 }
}
