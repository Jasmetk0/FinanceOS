import type {DatabaseSync} from "node:sqlite";
import {readTradeLeg} from "../shared/kraken-trade-legs.ts";
type Row=Record<string,unknown>;
type LedgerBackupRow={account_id:string;ledger_id:string;ref_id:string|null;raw_json:string};
const identifier=(v:unknown):v is string=>typeof v==="string"&&v.trim()!==""&&v.length<=250;
export function validateKrakenLedgerBackup(input:unknown):LedgerBackupRow[]{
 if(input===undefined)return [];
 if(!Array.isArray(input)||input.length>1000000)throw Error("Invalid Kraken ledger backup");
 const seen=new Set<string>();
 return input.map(value=>{
   if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Invalid Kraken ledger row");
   const row=value as Row;
   if(!identifier(row.account_id)||!identifier(row.ledger_id)||typeof row.raw_json!=="string"||row.raw_json.length>1000000)throw Error("Invalid Kraken ledger row");
   const raw=JSON.parse(row.raw_json);
   if(!raw||typeof raw!=="object"||Array.isArray(raw)||raw.type!=="trade")throw Error("Invalid Kraken trade ledger payload");
   const ref=readTradeLeg(row.ledger_id,raw).ref;
   if(row.ref_id!==ref)throw Error("Kraken ledger reference mismatch");
   const key=JSON.stringify([row.account_id,row.ledger_id]);
   if(seen.has(key))throw Error("Duplicate Kraken ledger key");
   seen.add(key);
   return {account_id:row.account_id,ledger_id:row.ledger_id,ref_id:ref,raw_json:row.raw_json};
 });
}
export function restoreKrakenLedgerBackup(db:DatabaseSync,rows:readonly LedgerBackupRow[]){
 const account=db.prepare("SELECT provider FROM accounts WHERE id=?");
 const put=db.prepare("INSERT INTO kraken_trade_ledger(account_id,ledger_id,ref_id,raw_json) VALUES(?,?,?,?) ON CONFLICT(account_id,ledger_id) DO UPDATE SET ref_id=excluded.ref_id,raw_json=excluded.raw_json");
 db.exec("SAVEPOINT kraken_backup_evidence");
 try{
   for(const row of rows){
     if(account.get(row.account_id)?.provider!=="kraken")throw Error("Missing Kraken account in backup");
     put.run(row.account_id,row.ledger_id,row.ref_id,row.raw_json);
   }
   db.exec("RELEASE kraken_backup_evidence");
 }catch(error){db.exec("ROLLBACK TO kraken_backup_evidence");db.exec("RELEASE kraken_backup_evidence");throw error;}
}
// Missing legacy metadata is not evidence that a provider measured this value.
export function snapshotEvidenceFields(row:Row):[string,string,string|null]{
 const source=typeof row.source==="string"&&row.source.trim()!==""?row.source:"reconstructed";
 const quality=typeof row.source==="string"&&row.source.trim()!==""&&typeof row.quality==="string"&&row.quality.trim()!==""?row.quality:"partial";
 return [source,quality,typeof row.raw_json==="string"?row.raw_json:null];
}

// Validate explicitly present collections without silently discarding rows.
// Older backups may omit newer collections.
export function readBackupRows(input:unknown):Row[]{
 if(input===undefined)return [];
 if(!Array.isArray(input)||input.some(v=>!v||typeof v!=="object"||Array.isArray(v)))
   throw Error("Invalid backup collection or row.");
 return input as Row[];
}
export function validateBackupKeys(rows:readonly Row[],required:readonly string[],unique:readonly (readonly string[])[]){
 const seen=unique.map(()=>new Set<string>());
 for(const row of rows){
   for(const field of required){
     if(typeof row[field]!=="string"||!(row[field] as string).trim())
       throw Error("Missing or invalid backup identity: "+field);
   }
   for(const [i,fields] of unique.entries()){
     const key=JSON.stringify(fields.map(f=>row[f]));
     if(seen[i].has(key))throw Error("Duplicate backup identity: "+fields.join(", "));
     seen[i].add(key);
   }
 }
}
