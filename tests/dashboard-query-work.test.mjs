import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { getP2pAllocationResidual } from "../lib/server/dashboard-allocation.mjs";

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(`
    CREATE TABLE accounts(id TEXT PRIMARY KEY, type TEXT, total_value_czk REAL);
    CREATE TABLE holdings(account_id TEXT, market_value_czk REAL);
    CREATE INDEX idx_holdings_account ON holdings(account_id);
  `);
  return db;
}

test("single statement preserves per-account positive residuals including unrepresented accounts",t=>{
  const db=fixture(t);
  db.exec(`
    INSERT INTO accounts VALUES ('a','p2p',100),('b','p2p',200),('c','p2p',50),
      ('d','brokerage',900),('e','p2p',-100),('f','p2p',NULL);
    INSERT INTO holdings VALUES ('a',40),('a',20),('b',250),('d',10),('f',NULL);
  `);
  assert.equal(getP2pAllocationResidual(db),90);
});

test("aggregate matches old per-account residual loop on 200 deterministic synthetic accounts",t=>{
  const db=fixture(t);
  const a=db.prepare("INSERT INTO accounts VALUES (?, ?, ?)");
  const h=db.prepare("INSERT INTO holdings VALUES (?, ?)");
  for(let i=0;i<200;i++){
    a.run("a"+i,i%5===0?"crypto":"p2p",i*13.125);
    if(i%3)h.run("a"+i,i*11.25);
    if(i%7)h.run("a"+i,i*4.5);
  }
  let previous=0;
  const represented=db.prepare("SELECT COALESCE(SUM(market_value_czk),0) AS total FROM holdings WHERE account_id = ?");
  for(const account of db.prepare("SELECT id,total_value_czk FROM accounts WHERE type='p2p'").all())
    previous+=Math.max(0,account.total_value_czk-represented.get(account.id).total);
  let queries=0;
  const observed={prepare(sql){queries++;return db.prepare(sql);}};
  assert.equal(getP2pAllocationResidual(observed),previous);
  assert.equal(queries,1);
});

test("empty or non-P2P database yields zero residual",t=>{
  const db=fixture(t);
  assert.equal(getP2pAllocationResidual(db),0);
  db.exec("INSERT INTO accounts VALUES ('x','crypto',1000)");
  assert.equal(getP2pAllocationResidual(db),0);
});

test("overview and performance use chart-only analytics; full report and AI export retain history",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  for(const p of ["app/page.tsx","app/performance/page.tsx"]){
    const page=read(p);
    assert.ok(page.includes("const chart = getPortfolioHistoryChart()"));
    assert.ok(!page.includes("getHistoryData()"));
  }
  assert.ok(read("app/history/page.tsx").includes("getHistoryData()"));
  const ai=read("lib/server/ai-context.ts");
  assert.ok(ai.includes("getDashboardData({ includeRecentTransactions: false })"));
  assert.ok(ai.includes("snapshots: dashboard.portfolioSeries"));
  assert.ok(ai.includes("options.transactions ? getTransactions(250).map(projectAiTransaction) : []"));
  assert.ok(read("app/page.tsx").includes("includePortfolioSeries: false"));
  assert.ok(read("app/investments/page.tsx").includes("includeRecentTransactions: false"));
  const analytics=read("lib/server/analytics.ts");
  assert.ok(analytics.includes("return cachedPortfolioChart(getDb(),"));
  assert.ok(analytics.includes("const interactiveChart = getPortfolioHistoryChartData(db)"));
  assert.ok(analytics.includes("createRevisionReadCache(buildHistoryData)"));
  assert.ok(analytics.includes("return cachedHistoryReport(getDb(),"));
  assert.ok(analytics.includes("options.includePortfolioSeries === false"));
  assert.ok(analytics.includes("options.includeRecentTransactions === false"));
});


test("AI context reuses request-local analytics for insights without removing standalone fallbacks",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const ai=read("lib/server/ai-context.ts");
  assert.ok(ai.includes("getCashFlowData(24, { includeLabels: options.cashFlowLabels })"));
  assert.ok(ai.includes("getInsightsData({ dashboard, cashFlow, performance })"));
  const analytics=read("lib/server/analytics.ts");
  assert.ok(analytics.includes("inputs.dashboard ?? getDashboardData("));
  assert.ok(analytics.includes("inputs.cashFlow ?? getCashFlowData(6)"));
  assert.ok(analytics.includes("inputs.performance ?? getPerformanceData()"));
  assert.ok(analytics.includes("cashFlow.months.slice(-3)"));
  assert.ok(analytics.includes("[...dashboard.holdings].sort("));
});
