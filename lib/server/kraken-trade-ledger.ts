import type {DatabaseSync} from "node:sqlite";
import {readTradeLeg,reconcileTradeLegs,type TradeLeg,type TradeSource} from "../shared/kraken-trade-legs.ts";
export function ensureKrakenTradeLegTable(db:DatabaseSync){
 db.exec(`CREATE TABLE IF NOT EXISTS kraken_trade_ledger(
 account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 ledger_id TEXT NOT NULL, ref_id TEXT, raw_json TEXT NOT NULL,
 PRIMARY KEY(account_id,ledger_id));
 CREATE INDEX IF NOT EXISTS idx_kraken_trade_ledger_ref ON kraken_trade_ledger(account_id,ref_id);`);
}
export function storeKrakenTradeLegs(db:DatabaseSync,accountId:string,entries:readonly [string,Record<string,unknown>][]){
 const put=db.prepare("INSERT INTO kraken_trade_ledger(account_id,ledger_id,ref_id,raw_json) VALUES(?,?,?,?) ON CONFLICT(account_id,ledger_id) DO UPDATE SET ref_id=excluded.ref_id,raw_json=excluded.raw_json");
 db.exec("SAVEPOINT kraken_ledger_evidence");
 try{
   let count=0;
   for(const [id,raw] of entries){if(raw.type!=="trade")continue;const leg=readTradeLeg(id,raw);put.run(accountId,id,leg.ref,JSON.stringify(raw));count++;}
   db.exec("RELEASE kraken_ledger_evidence");return count;
 }catch(error){db.exec("ROLLBACK TO kraken_ledger_evidence");db.exec("RELEASE kraken_ledger_evidence");throw error;}
}
export function readKrakenTradeAudit(db:DatabaseSync,year:number,asOf:string){
 const rows=db.prepare(`SELECT t.account_id,t.external_id,t.occurred_at,t.kind,t.currency,t.quantity,t.amount,t.raw_json,a.external_id AS base_raw
 FROM transactions t LEFT JOIN assets a ON a.id=t.asset_id
 WHERE t.provider='kraken' AND t.external_id LIKE 'trade:%' AND substr(t.occurred_at,1,10) BETWEEN ? AND ?
 ORDER BY t.occurred_at DESC,t.id`).all(String(year)+"-01-01",asOf);
 const ledger=db.prepare("SELECT account_id,ledger_id,raw_json FROM kraken_trade_ledger").all();
 const byRef=new Map<string,TradeLeg[]>();let unlinked=0;
 const key=(account:unknown,ref:unknown)=>JSON.stringify([account,ref]);
 for(const l of ledger){
   const leg=readTradeLeg(String(l.ledger_id),l.raw_json);
   if(!leg.ref){unlinked++;continue;}
   const k=key(l.account_id,leg.ref),list=byRef.get(k)??[];list.push(leg);byRef.set(k,list);
 }
 const n=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?v:null;
 const counts={matched:0,missing:0,conflict:0,unsupported:0};
 const details=rows.map(r=>{
   const trade:TradeSource={id:String(r.external_id).slice(6),date:String(r.occurred_at).slice(0,10),kind:String(r.kind),baseRaw:typeof r.base_raw==="string"?r.base_raw:null,quote:String(r.currency),quantity:n(r.quantity),amount:n(r.amount),raw:r.raw_json};
   const result=reconcileTradeLegs(trade,byRef.get(key(r.account_id,trade.id))??[]);counts[result.status]++;return {...result,accountId:String(r.account_id)};
 });
 return {year,asOf,count:rows.length,counts,storedLedgerCount:ledger.length,unlinked,details:details.slice(0,100),truncated:details.length>100};
}
