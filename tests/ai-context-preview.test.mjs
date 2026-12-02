import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {readAiContextPreview} from "../lib/server/ai-context-preview-query.ts";

test("analyst preview needs only inventory tables and counts actual account snapshots", t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT, provider TEXT, total_value_czk REAL);
 CREATE TABLE assets(id TEXT);
 CREATE TABLE holdings(asset_id TEXT, account_id TEXT);
 CREATE TABLE snapshots(account_id TEXT, recorded_at TEXT);`);
 assert.deepEqual(readAiContextPreview(db),{accounts:0,holdings:0,snapshots:0});
 db.exec(`INSERT INTO accounts VALUES ('a','manual',0),('b','kraken',0),('c','manual',1);
 INSERT INTO assets VALUES ('asset');
 INSERT INTO holdings VALUES ('asset','b'),('asset','c'),('missing','b');
 INSERT INTO snapshots VALUES ('b','2026-01-01'),('c','2026-01-01'),('b','2026-01-02');`);
 assert.deepEqual(readAiContextPreview(db),{accounts:2,holdings:2,snapshots:3});
});
test("analyst page does not construct an export during rendering",()=>{
 const page=readFileSync(new URL("../app/analyst/page.tsx",import.meta.url),"utf8");
 assert.match(page,/getAiContextPreview\(\)/);
 assert.doesNotMatch(page,/buildAiContext|lib\/server\/ai-context"/);
});
