import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {ensureKrakenTradeLegTable,storeKrakenTradeLegs} from "../lib/server/kraken-trade-ledger.ts";
import {validateKrakenLedgerBackup,restoreKrakenLedgerBackup,snapshotEvidenceFields} from "../lib/server/backup-evidence.ts";
test("logical backup round trips exact Kraken raw rows and rejects invalid identities",t=>{
 const src=new DatabaseSync(":memory:"),dst=new DatabaseSync(":memory:");t.after(()=>{src.close();dst.close();});
 for(const db of [src,dst]){db.exec("PRAGMA foreign_keys=ON;CREATE TABLE accounts(id TEXT PRIMARY KEY,provider TEXT);INSERT INTO accounts VALUES ('a','kraken'),('b','manual');");ensureKrakenTradeLegTable(db);}
 storeKrakenTradeLegs(src,"a",[["L1",{type:"trade",refid:"T1",asset:"XXBT",amount:"-0.1",fee:"0.001"}]]);
 const original=src.prepare("SELECT * FROM kraken_trade_ledger").all();
 const rows=validateKrakenLedgerBackup(JSON.parse(JSON.stringify(original)));
 restoreKrakenLedgerBackup(dst,rows);restoreKrakenLedgerBackup(dst,rows);
 assert.deepEqual(dst.prepare("SELECT * FROM kraken_trade_ledger").all(),original);
 for(const invalid of [[...rows,...rows],[{...rows[0],ref_id:"wrong"}],[{...rows[0],raw_json:"{}"}],null])assert.throws(()=>validateKrakenLedgerBackup(invalid));
 assert.throws(()=>restoreKrakenLedgerBackup(dst,[{...rows[0],ledger_id:"L2"},{...rows[0],account_id:"b"}]));
 assert.equal(dst.prepare("SELECT COUNT(*) AS n FROM kraken_trade_ledger").get().n,1);
 assert.deepEqual(validateKrakenLedgerBackup(undefined),[]);
});
test("snapshot metadata survives round trip and legacy absence is partial",()=>{
 assert.deepEqual(snapshotEvidenceFields({source:"reconstructed",quality:"partial",raw_json:'{"test":1}'}),["reconstructed","partial",'{"test":1}']);
 assert.deepEqual(snapshotEvidenceFields({source:"provider",quality:"verified"}),["provider","verified",null]);
 assert.deepEqual(snapshotEvidenceFields({}),["reconstructed","partial",null]);
 assert.deepEqual(snapshotEvidenceFields({quality:"verified"}),["reconstructed","partial",null]);
});
