import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";

export const BENCHMARK_FIXTURE_VERSION = "generic-brokerage-v2";
export const BENCHMARK_FIXTURE_METHODOLOGY = "Complete synthetic manual brokerage ledgers; no broker API or CSV history coverage is claimed. Provider-specific history is exercised separately.";

const DAY=86400000;
const STALE_END=Date.UTC(2026,0,1);
export function benchmarkDate(asOf, i, days) {
  const end=asOf===null?STALE_END:Date.parse(asOf+"T00:00:00.000Z");
  if(!Number.isFinite(end) || (asOf!==null && new Date(end).toISOString().slice(0,10)!==asOf))
    throw Error("Invalid benchmark as-of date");
  return new Date(end-(days-1-i)*DAY).toISOString();
}

/** Only called with the newly initialized database in a unique temp directory. */
export function seedBenchmarkDatabase(file, profile, asOf=null) {
  const date=(i,days)=>benchmarkDate(asOf,i,days);
  if (!existsSync(file)) throw Error("Benchmark database was not initialized");
  const db=new DatabaseSync(file);
  try {
    db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE;");
    try {
      if (db.prepare("SELECT COUNT(*) AS n FROM connections").get().n !== 0 ||
          db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n !== 0 ||
          db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE provider <> 'manual'").get().n !== 0)
        throw Error("Refusing to seed a nonempty database");
      const a=db.prepare(`INSERT INTO accounts
        (id,provider,external_id,name,type,currency,total_value_czk,invested_value_czk,cash_value_czk,
        total_value,invested_value,cash_value,realized_pnl_status,unrealized_pnl_status,updated_at)
        VALUES(?,?,?,?,?,'CZK',100000,90000,10000,100000,90000,10000,'available','available',?)`);
      const asset=db.prepare(`INSERT INTO assets
        (id,provider,external_id,symbol,name,asset_class,currency,listing_symbol)
        VALUES(?,'manual',?,?,?,'stock','CZK',?)`);
      const holding=db.prepare(`INSERT INTO holdings
        (id,account_id,asset_id,quantity,current_price,currency,market_value,market_value_czk,
        unrealized_pnl,unrealized_pnl_czk,updated_at)
        VALUES(?,?,?,10,100,'CZK',1000,1000,10,10,?)`);
      const tx=db.prepare(`INSERT INTO transactions
        (id,provider,account_id,external_id,kind,occurred_at,currency,amount,amount_czk,
        asset_id,quantity,price,category,flow_scope,note)
        VALUES(?,'manual',?,?,?,?,'CZK',?,?,?,?,?,?,?,?)`);
      const snap=db.prepare(`INSERT INTO snapshots
        (account_id,recorded_at,total_value_czk,cash_value_czk,invested_value_czk,source,quality)
        VALUES(?,?,?,?,?,'provider','verified')`);
      const end=date(profile.days-1,profile.days);
      // Generic workload: the generator supplies the entire owner ledger for
      // each manual brokerage account. Do not invent shared T212 completion.
      for(let i=0;i<profile.accounts;i++)
        a.run("bench-account-"+i,"manual","bench-"+i,"BENCH ACCOUNT "+i,"brokerage",end);
      for(let i=0;i<profile.assets;i++){
        const symbol="BENCH"+i;
        asset.run("bench-asset-"+i,symbol+"_US_EQ",symbol,"BENCH ASSET "+i,symbol);
        holding.run("bench-holding-"+i,"bench-account-"+(i%profile.accounts),"bench-asset-"+i,end);
      }
      for(let i=0;i<profile.transactions;i++){
        const kind=i%10===0?"deposit":i%10===1?"withdrawal":i%10===2?"dividend":i%10===3?"sell":"buy";
        const isFlow=kind==="deposit"||kind==="withdrawal";
        const amount=asOf===null ? (kind==="buy"||kind==="withdrawal"?-100:100)
          : kind==="deposit"?200:kind==="withdrawal"?-50:kind==="buy"?-100:100;
        const day=Math.floor(i*profile.days/profile.transactions);
        const account="bench-account-"+((asOf===null?i:Math.floor(i/10))%profile.accounts);
        const assetId=isFlow?null:"bench-asset-"+(i%profile.assets);
        tx.run("bench-tx-"+i,account,"bench-tx-"+i,kind,date(day,profile.days),amount,amount,
          assetId,isFlow?null:1,isFlow?null:100,isFlow?(kind==="deposit"?"cash_in_external":"cash_out_external"):null,
          isFlow?"external":"not_applicable","BENCH TRANSACTION "+i);
      }
      for(let i=0;i<profile.days;i++) for(let j=0;j<profile.accounts;j++){
        const value=50000+i*20+j*1000;
        snap.run("bench-account-"+j,date(i,profile.days),value,1000,value-1000);
      }
      // Cover reconstruction with a bounded deterministic price fixture in both builds.
      const price=db.prepare("INSERT INTO asset_prices(asset_id,price_date,close,currency,close_czk,source,imported_at) VALUES(?,?,?,'CZK',?,'benchmark',?)");
      for(let i=0;i<Math.floor(profile.assets/4);i++)for(let d=0;d<Math.min(profile.days,90);d++){
        const close=80+i%13+d*0.25;
        price.run("bench-asset-"+i,date(profile.days-Math.min(profile.days,90)+d,profile.days).slice(0,10),close,close,end);
      }
      db.exec("COMMIT;");
    }catch(error){db.exec("ROLLBACK;");throw error;}
    const counts={};
    for(const table of ["accounts","assets","holdings","transactions","snapshots"])
      counts[table]=db.prepare("SELECT COUNT(*) AS n FROM "+table+" WHERE "+(table==="snapshots"?"account_id":"id")+" LIKE 'bench-%'").get().n;
    counts.asset_prices=db.prepare("SELECT COUNT(*) AS n FROM asset_prices WHERE asset_id LIKE 'bench-%'").get().n;
    if(counts.asset_prices!==Math.floor(profile.assets/4)*Math.min(profile.days,90)||counts.accounts!==profile.accounts||counts.assets!==profile.assets||
      counts.holdings!==profile.assets||counts.transactions!==profile.transactions||
      counts.snapshots!==profile.accounts*profile.days)throw Error("Fixture count mismatch");
    counts.providerCounts=Object.fromEntries(db.prepare("SELECT provider,COUNT(*) AS n FROM accounts WHERE id LIKE 'bench-account-%' GROUP BY provider ORDER BY provider").all().map(row=>[String(row.provider),Number(row.n)]));
    return counts;
  }finally{db.close();}
}
