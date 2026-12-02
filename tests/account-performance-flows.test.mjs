import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readAccountPerformanceFlows} from "../lib/server/account-performance-flows.ts";
function fixture(t){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,type TEXT);
 CREATE TABLE transactions(account_id TEXT,provider TEXT,kind TEXT,category TEXT,occurred_at TEXT,amount_czk REAL,transfer_value_czk REAL,flow_scope TEXT);
 CREATE INDEX idx_transactions_account_occurred ON transactions(account_id,occurred_at ASC);
 CREATE INDEX idx_transactions_account_kind_scope ON transactions(account_id,kind,flow_scope,occurred_at ASC);
 INSERT INTO accounts VALUES ('a','brokerage'),('b','crypto'),('c','p2p'),('empty','brokerage'),('manual','cash');
 `);
 const insert=db.prepare("INSERT INTO transactions VALUES (?,?,?,?,?,?,?,?)");
 const cases=[
 ["trading212","deposit",null,100,null,"external"],
 ["trading212","withdrawal",null,-12,null,"external"],
 ["trading212","deposit",null,20,null,"legacy"],
 ["kraken","deposit",null,31,null,"legacy"],
 ["investown","withdrawal",null,7,null,"legacy"],
 ["mintos","income","external_reward",5,null,"legacy"],
 ["trading212","income","card_cashback",3,null,"external"],
 ["trading212","income","card_cashback",3,null,"internal"],
 ["trading212","transfer","internal_transfer",9,null,"internal"],
 ["trading212","transfer","internal_transfer:cfd",-10,null,"internal"],
 ["phantom","transfer",null,null,-11,"unclassified"],
 ["phantom","transfer",null,null,null,"unclassified"],
 ["trading212","deposit",null,20,null,"unclassified"],
 ["kraken","adjustment",null,null,null,"unclassified"],
 ["kraken","buy",null,-80,null,"unclassified"],
 ["trading212","deposit",null,null,null,"external"],
 ["trading212","income","dividend",12,null,"external"]
 ];
 for(const id of ["a","b","c","manual"])for(let i=0;i<cases.length;i++){
   const [provider,kind,category,amount,transfer,scope]=cases[i];
   insert.run(id,provider,kind,category,"2026-01-"+String(1+Math.floor(i/3)).padStart(2,"0"),amount,transfer,scope);
 }
 return db;
}
const plain=rows=>rows.map(r=>Object.fromEntries(Object.entries(r).filter(([key])=>key!=="account_id")));
test("batched evidence preserves known flow streams and extends legacy gap detection",t=>{
 const db=fixture(t);
 const result=readAccountPerformanceFlows(db);
 const cash=db.prepare(`
        SELECT kind, category, occurred_at, amount_czk
        FROM transactions
        WHERE account_id = ?
          AND amount_czk IS NOT NULL
          AND (
            (
              kind IN ('deposit', 'withdrawal')
              AND (
                flow_scope = 'external'
                OR (
                  flow_scope = 'legacy'
                  AND provider IN ('kraken', 'investown', 'mintos')
                )
              )
            )
            OR (
              kind = 'income'
              AND category IN (
                'card_cashback',
                'external_reward',
                'referral_reward',
                'campaign_reward'
              )
              AND (
                flow_scope = 'external'
                OR provider IN ('investown', 'mintos')
              )
            )
          )
        ORDER BY occurred_at ASC, rowid ASC
      `);
 const transfers=db.prepare(`
        SELECT
          provider, occurred_at, amount_czk, transfer_value_czk,
          flow_scope, category
        FROM transactions
        WHERE account_id = ?
          AND kind = 'transfer'
          AND (
            transfer_value_czk IS NOT NULL
            OR (
              provider = 'trading212'
              AND flow_scope = 'internal'
              AND category IN ('internal_transfer', 'internal_transfer:cfd')
              AND amount_czk IS NOT NULL
            )
          )
        ORDER BY occurred_at ASC, rowid ASC
      `);
 const gap=db.prepare(`
        SELECT
          COUNT(*) AS count,
          SUM(
            CASE
              WHEN kind IN ('deposit', 'withdrawal', 'adjustment')
                AND amount_czk IS NOT NULL
              THEN ABS(amount_czk)
              ELSE 0
            END
          ) AS known_value_czk
        FROM transactions
        WHERE account_id = ?
          AND flow_scope = 'unclassified'
          AND (
            kind IN ('deposit', 'withdrawal', 'adjustment')
            OR (
              kind = 'transfer'
              AND transfer_value_czk IS NULL
            )
          )
      `);
 for(const id of ["a","b","c","empty"]){
   assert.deepEqual(plain(result.cash.get(id)??[]),plain(cash.all(id)));
   assert.deepEqual(plain(result.transfers.get(id)??[]),plain(transfers.all(id)));
   const old=gap.get(id),actual=result.gaps.get(id);
   assert.equal(actual?.count??0,old.count+(id==='empty'?0:1)); // classified missing CZK deposit
   assert.equal(actual?.known_value_czk??0,old.known_value_czk??0);
 }
 assert.equal(result.cash.has("manual"),false);
 assert.equal(result.transfers.has("manual"),false);
 assert.equal(result.gaps.has("manual"),false);
});
test("account query count remains three with many empty accounts",t=>{
 const db=fixture(t),insert=db.prepare("INSERT INTO accounts VALUES (?,'brokerage')");
 for(let i=0;i<1000;i++)insert.run("extra-"+i);
 let calls=0;
 const r=readAccountPerformanceFlows({prepare(sql){calls++;return db.prepare(sql);}});
 assert.equal(calls,3);assert.equal(r.cash.size,3);assert.equal(r.transfers.size,3);assert.equal(r.gaps.size,3);
});

test("single-account scope returns the same evidence without reading other accounts",t=>{
 const db=fixture(t);
 const all=readAccountPerformanceFlows(db);
 for(const id of ["a","b","c","empty","manual","missing","' OR 1=1 --"]){
   const one=readAccountPerformanceFlows(db,id);
   for(const kind of ["cash","transfers","gaps"]){
     assert.deepEqual(one[kind].get(id),all[kind].get(id));
     assert.ok([...one[kind].keys()].every(key=>key===id));
   }
 }
});

test("missing classified capital is a gap across account and portfolio, zero is known",async t=>{
 const db=fixture(t);
 const {PORTFOLIO_FLOW_GAP,ACCOUNT_FLOW_GAP}=await import("../lib/server/performance-flow-gaps.ts");
 db.exec("DELETE FROM transactions");
 const insert=db.prepare("INSERT INTO transactions VALUES ('a',?,?,?,'2026-01-01',?,?,?)");
 insert.run("trading212","deposit",null,null,null,"external");
 insert.run("kraken","withdrawal",null,null,null,"legacy");
 insert.run("mintos","income","external_reward",null,null,"legacy");
 insert.run("trading212","deposit",null,0,null,"external");
 insert.run("trading212","income","card_cashback",null,null,"internal");
 insert.run("trading212","transfer","internal_transfer",null,null,"internal");
 insert.run("phantom","transfer",null,null,-11,"unclassified");
 insert.run("trading212","dividend",null,null,null,"not_applicable");
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions t WHERE "+PORTFOLIO_FLOW_GAP).get().n,4);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions t WHERE "+ACCOUNT_FLOW_GAP).get().n,4);
 const result=readAccountPerformanceFlows(db);
 assert.equal(result.gaps.get("a").count,4);
 assert.equal(result.cash.get("a").length,1);
 assert.equal(result.cash.get("a")[0].amount_czk,0);
});

test("invalid non-null cash values and transfer values block completeness rather than becoming zero",async t=>{
 const db=fixture(t);
 const {PORTFOLIO_FLOW_GAP}=await import("../lib/server/performance-flow-gaps.ts");
 db.exec("DELETE FROM transactions");
 const insert=db.prepare("INSERT INTO transactions VALUES ('a',?,?,?,'2026-01-01',?,?,?)");
 insert.run("trading212","deposit",null,Infinity,null,"external");
 insert.run("kraken","withdrawal",null,"invalid",null,"legacy");
 insert.run("mintos","income","external_reward",-Infinity,null,"legacy");
 insert.run("trading212","deposit",null,0,null,"external");
 insert.run("trading212","transfer","internal_transfer",10,Infinity,"internal");
 insert.run("phantom","transfer",null,null,"invalid","unclassified");
 const result=readAccountPerformanceFlows(db);
 assert.equal(result.gaps.get("a").count,5);
 assert.equal(result.gaps.get("a").known_value_czk,0);
 assert.equal(result.cash.get("a").length,1);
 assert.equal(result.cash.get("a")[0].amount_czk,0);
 assert.equal(result.transfers.has("a"),false);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions t WHERE "+PORTFOLIO_FLOW_GAP).get().n,5);
});
