import type {DatabaseSync} from "node:sqlite";

type Entry<T>={revision:string;calendar:string;value:T};
// SQLite data_version detects other connections; total_changes detects writes
// on this connection, including rolled-back DML. Schema version catches DDL.
function revision(db:DatabaseSync){
 const row=db.prepare("SELECT total_changes() AS changes, (SELECT data_version FROM pragma_data_version) AS external, (SELECT schema_version FROM pragma_schema_version) AS schema").get();
 if(!row||!Number.isSafeInteger(row.changes)||!Number.isSafeInteger(row.external)||!Number.isSafeInteger(row.schema))return null;
 return [row.changes,row.external,row.schema].join(":");
}
function inTransaction(db:DatabaseSync){
 // Node 22.16+/24 expose this runtime property; older types do not.
 return (db as DatabaseSync & {isTransaction?:boolean}).isTransaction;
}
function freezePlain(value:unknown){
 if(value!==null&&typeof value==="object"&&!Object.isFrozen(value)){
   for(const child of Object.values(value))freezePlain(child);
   Object.freeze(value);
 }
}

/** For synchronous, read-only builders returning plain acyclic JSON-like
 * values. Keep at most one immutable result per connection. Never cache
 * transaction-local state, and never publish an unstable revision. */
export function createRevisionReadCache<T>(build:(db:DatabaseSync)=>T){
 const entries=new WeakMap<DatabaseSync,Entry<T>>();
 return (db:DatabaseSync,calendar:string):T=>{
   if(inTransaction(db)!==false)return build(db);
   const before=revision(db);
   if(before===null)return build(db);
   const hit=entries.get(db);
   if(hit?.revision===before&&hit.calendar===calendar)return hit.value;
   // Read a consistent SQLite snapshot across the builder's queries.
   db.exec("BEGIN DEFERRED");
   let value:T;
   try{
     value=build(db);
     db.exec("COMMIT");
   }catch(error){
     if(inTransaction(db)===true)db.exec("ROLLBACK");
     throw error;
   }
   const after=revision(db);
   if(after===before){
     freezePlain(value);
     entries.set(db,{revision:after,calendar,value});
   }
   return value;
 };
}
