import type {DatabaseSync} from "node:sqlite";
import {explicitFillType} from "../shared/gross-sale-evidence.ts";
export const ORDER_REVIEW_CATEGORY="trading212_order_review";
export function isExplicitNonTrade(type:unknown):boolean{
 return typeof type==="string"&&type.trim()!==""&&type!=="TRADE";
}
/** A provider snapshot is independent evidence; only derived snapshots are downgraded. */
export function invalidateTrading212OrderHistory(db:DatabaseSync,accountId:string){
 return Number(db.prepare("UPDATE snapshots SET quality='partial' WHERE account_id=? AND source='reconstructed' AND quality<>'partial'").run(accountId).changes);
}
/** Quarantine only coarse historical order rows with explicit nontrade fills.
 * Retain old derived amounts and quantities for audit; never consume them as
 * verified cash or unit changes in reconstruction. */
export function repairTrading212OrderSemantics(db:DatabaseSync){
 db.exec("SAVEPOINT t212_order_repair");
 try{
   const rows=db.prepare(`SELECT id,raw_json FROM transactions
     WHERE provider='trading212' AND external_id LIKE 'order:%' AND kind IN ('buy','sell')
       AND COALESCE(category,'')='' AND COALESCE(flow_scope,'legacy') IN ('legacy','not_applicable')`).all();
   const update=db.prepare("UPDATE transactions SET kind='adjustment',category=?,flow_scope='unclassified' WHERE id=?");
   let changed=0;
   for(const row of rows){
     if(typeof row.raw_json!=="string"||row.raw_json.includes('"financeOs'))continue;
     if(isExplicitNonTrade(explicitFillType(row.raw_json)))changed+=Number(update.run(ORDER_REVIEW_CATEGORY,String(row.id)).changes);
   }
   const accounts=db.prepare("SELECT DISTINCT account_id FROM transactions WHERE provider='trading212' AND category=?").all(ORDER_REVIEW_CATEGORY);
   let downgraded=0;
   for(const row of accounts)downgraded+=invalidateTrading212OrderHistory(db,String(row.account_id));
   db.exec("RELEASE t212_order_repair");
   return {changed,downgraded};
 }catch(error){db.exec("ROLLBACK TO t212_order_repair");db.exec("RELEASE t212_order_repair");throw error;}
}
