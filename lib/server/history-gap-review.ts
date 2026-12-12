import { createRevisionReadCache } from "./revision-read-cache.ts";
import type { DatabaseSync } from "node:sqlite";
import { recordedReportDay } from "../shared/recorded-report-day.ts";
import { ACCOUNT_FLOW_GAP, PORTFOLIO_FLOW_GAP } from "./performance-flow-gaps.ts";

type Issue = "deposit" | "distribution" | "order" | "wallet" | "transfer" | "other";
type Entry = {
  day: string | null;
  account: string;
  symbol: string | null;
  currency: string;
  amount: number | null;
  czk: number | null;
  fee: number | null;
  balanceChange: number | null;
  closeEstimateCzk: number | null;
  feeEstimateCzk: number | null;
  accountGap: boolean;
  portfolioGap: boolean;
};
type Group = {
  issue: Issue;
  count: number;
  first: string | null;
  last: string | null;
  knownCzk: number;
  missingCzk: number;
  items: Entry[];
};

function money(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function issueFor(row: Record<string,unknown>): Issue {
  if(row.provider==="trading212"){
    if(row.category==="cash_in_unclassified")return "deposit";
    if(row.category==="trading212_distribution_review")return "distribution";
    if(row.category==="trading212_order_review")return "order";
  }
  if(row.kind==="transfer")return row.provider==="kraken" ? "wallet" : "transfer";
  return "other";
}

/** Same predicates as the charts. Keep provider JSON, notes and payment identifiers
 * off the page. A stored zero for an unknown order is not a known cash amount. */
export function readHistoryGapReview(db: DatabaseSync, today = new Date().toISOString().slice(0,10)) {
  const groups = new Map<Issue,Group>();
  const rows = db.prepare(`
    WITH scope AS (
      SELECT COUNT(*)=1 AS invest_only FROM accounts
      WHERE provider='trading212' AND type IN ('brokerage','crypto','p2p')
    )
    SELECT t.provider,t.kind,t.category,t.currency,t.amount,t.amount_czk,t.transfer_value_czk,
           t.occurred_at,t.fee,t.quantity,a.name AS account,s.symbol,p.close_czk,
           ${ACCOUNT_FLOW_GAP} AS account_gap,
           (${PORTFOLIO_FLOW_GAP} OR (scope.invest_only AND t.provider='trading212'
              AND t.kind='transfer' AND t.flow_scope='internal' AND t.category='internal_transfer:cfd'
              AND ${ACCOUNT_FLOW_GAP})) AS portfolio_gap
    FROM transactions t JOIN accounts a ON a.id=t.account_id
    LEFT JOIN assets s ON s.id=t.asset_id
    LEFT JOIN asset_prices p ON t.provider='kraken' AND t.kind='transfer'
      AND p.asset_id=t.asset_id AND p.price_date=substr(t.occurred_at,1,10)
    CROSS JOIN scope
    WHERE a.type IN ('brokerage','crypto','p2p') AND (${PORTFOLIO_FLOW_GAP} OR ${ACCOUNT_FLOW_GAP})
    ORDER BY t.occurred_at,t.id
  `).iterate();
  let total=0;
  let first: string | null=null;
  for(const row of rows){
    const issue=issueFor(row);
    const day=recordedReportDay(row.occurred_at);
    const group:Group=groups.get(issue) ?? {issue,count:0,first:null,last:null,knownCzk:0,missingCzk:0,items:[]};
    const amount=issue==="order" ? null : money(row.amount);
    const czk=issue==="order" ? null : row.kind==="transfer" ? money(row.transfer_value_czk) : money(row.amount_czk);
    if(day){
      first??=day;
      group.first??=day;
      group.last=day;
    }
    if(czk===null)group.missingCzk++;
    else group.knownCzk+=Math.abs(czk);
    group.count++;
    total++;
    groups.set(issue,group);
    if(group.items.length>=50)continue;
    const balanceChange=issue==="wallet" ? money(row.quantity) : null;
    const candidateFee=money(row.fee);
    const fee=balanceChange!==null && amount!==null && candidateFee!==null && candidateFee>=0 &&
      Math.abs(amount-candidateFee-balanceChange)<=Math.max(1e-10,Math.abs(balanceChange)*1e-10)
        ? candidateFee : null;
    const close=money(row.close_czk);
    // Indicative UTC close only. Do not write it into FIFO, wallet ownership
    // or performance capital, and never substitute a previous day's quote.
    const priced=issue==="wallet" && day && day<today && close!==null && close>0 ? close : null;
    group.items.push({
      day,account:String(row.account),symbol:row.symbol ? String(row.symbol) : null,
      currency:String(row.currency),amount,czk,fee,balanceChange,
      closeEstimateCzk:priced!==null && amount!==null ? money(priced*amount) : null,
      feeEstimateCzk:priced!==null && fee!==null ? money(priced*fee) : null,
      accountGap:row.account_gap===1,portfolioGap:row.portfolio_gap===1,
    });
  }
  const verified=db.prepare(`
    SELECT COUNT(*) FILTER(WHERE category='trading212_distribution_payout') AS payouts,
           COUNT(*) FILTER(WHERE category='trading212_stock_distribution') AS grants,
           COUNT(*) FILTER(WHERE category='trading212_stock_split' AND quantity>0) AS splits
    FROM transactions WHERE provider='trading212' AND kind='adjustment' AND flow_scope='internal'
  `).get();
  return {total,first,groups:[...groups.values()],payouts:Number(verified?.payouts??0),
    grants:Number(verified?.grants??0),splits:Number(verified?.splits??0)};
}

// The history report already caches by SQLite revision and UTC day. Keep
// its detail pane on the same invalidation rules without changing exports.
const cachedReview = createRevisionReadCache(readHistoryGapReview);
export function getHistoryGapReview(db: DatabaseSync) {
  return cachedReview(db,new Date().toISOString().slice(0,10));
}
