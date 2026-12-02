import type {DatabaseSync} from "node:sqlite";
import {classifyTrading212Distribution} from "../shared/trading212-distribution.ts";
/** Only coarse legacy rows from the dividends endpoint. Keep missing raw type
 * untouched: old history cannot be reclassified from absence of evidence. */
export function repairTrading212Distributions(db:DatabaseSync){
 const rows=db.prepare(`
   SELECT id,raw_json FROM transactions
   WHERE provider='trading212' AND external_id LIKE 'dividend:%'
     AND kind='dividend' AND COALESCE(category,'')='' AND quantity IS NULL
     AND COALESCE(flow_scope,'legacy') IN ('legacy','not_applicable')
 `).all();
 const update=db.prepare("UPDATE transactions SET kind=?,category=?,flow_scope=? WHERE id=? AND kind='dividend'");
 let changed=0,unverified=0;
 db.exec("SAVEPOINT t212_distribution_repair");
 try{
   for(const row of rows){
     let raw:Record<string,unknown>;
     try{if(typeof row.raw_json!=="string"||row.raw_json.length>1000000)throw Error();const v=JSON.parse(row.raw_json);if(!v||typeof v!=="object"||Array.isArray(v))throw Error();raw=v;}catch{unverified++;continue;}
     if(typeof raw.type!=="string"||!raw.type.trim()||Object.keys(raw).some(k=>k.startsWith("financeOs"))){unverified++;continue;}
     const classification=classifyTrading212Distribution(raw.type);
     if(classification.kind==="dividend")continue;
     changed+=Number(update.run(classification.kind,classification.category,classification.flowScope,String(row.id)).changes);
   }
   db.exec("RELEASE t212_distribution_repair");
   return {changed,unverified};
 }catch(error){db.exec("ROLLBACK TO t212_distribution_repair");db.exec("RELEASE t212_distribution_repair");throw error;}
}
