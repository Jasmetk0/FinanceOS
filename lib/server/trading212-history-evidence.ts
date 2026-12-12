import type { DatabaseSync } from "node:sqlite";
import { recordedReportDay } from "../shared/recorded-report-day.ts";

type Row = Record<string, unknown>;
type Decision = { category: string; quantity: number | null };
type Leg = { row: Row; units: number; price: number; net: number; isin: string };
const distributionReview = "trading212_distribution_review";
const orderReview = "trading212_order_review";
const payout = "trading212_distribution_payout";
const stock = "trading212_stock_distribution";
const split = "trading212_stock_split";

// These are cash payments on an instrument. The owner's principal does not
// change. They remain separate from ordinary dividends for tax reporting.
// https://docs.trading212.com/api/historical-events/dividends
const cashTypes = new Set([
  "TAX_EXEMPTED", "ORDINARY_MANUFACTURED_PAYMENT", "DIVIDEND_MANUFACTURED_PAYMENT",
  "DIVIDENDS_PAID_BY_US_CORPORATIONS_MANUFACTURED_PAYMENT",
  "DIVIDENDS_PAID_BY_FOREIGN_CORPORATIONS_MANUFACTURED_PAYMENT",
  "INTEREST_MANUFACTURED_PAYMENT", "INTEREST_PAID_BY_US_OBLIGORS_MANUFACTURED_PAYMENT",
  "INTEREST_PAID_BY_FOREIGN_CORPORATIONS_MANUFACTURED_PAYMENT",
]);

function object(value: unknown): Row {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
}
function parse(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 1_000_000) return {};
  try { return object(JSON.parse(raw)); } catch { return {}; }
}
function finite(x: unknown): x is number { return typeof x === "number" && Number.isFinite(x); }
function sameUnits(a: number, b: number) {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) <= Math.max(1e-8, Math.abs(b)*1e-9);
}

/** Work from original typed provider fields. No inference from amounts,
 * instrument names, dates alone or current balances. Returning no decision
 * keeps a candidate out of verified performance. */
export function trading212EventDecisions(rows: readonly Row[]) {
  const resolved = new Map<string, Decision>();
  const groups = new Map<string, Leg[]>();
  const refs = new Map<string, number>();
  const counts = new Map<string, number>();
  const parsed = rows.map(row => ({row,raw:parse(row.raw_json)}));
  const key = (row: Row, reference: unknown) => JSON.stringify([row.account_id,reference]);
  const group = (row: Row) => JSON.stringify([row.account_id,row.asset_id,recordedReportDay(row.occurred_at)]);
  for (const {row,raw} of parsed) {
    if (typeof raw.reference === "string" && String(row.external_id).startsWith("dividend:")) {
      const k = key(row,raw.reference.trim());
      refs.set(k,(refs.get(k) ?? 0)+1);
    }
    if (row.category === orderReview || row.category === split || row.category === stock) {
      counts.set(group(row),(counts.get(group(row)) ?? 0)+1);
    }
  }
  for (const {row,raw} of parsed) {
    const verified = row.category === split || row.category === stock || row.category === payout;
    if (row.flow_scope !== (verified ? "internal" : "unclassified")) continue;
    if (!row.asset_id || !row.account_id || row.kind !== "adjustment" ||
        !recordedReportDay(row.occurred_at) || !row.ticker || typeof row.currency !== "string" ||
        !/^[A-Z]{3}$/.test(row.currency) || row.currency !== row.account_currency ||
        Object.keys(raw).some(k=>k.startsWith("financeOs"))) continue;
    if (row.category === distributionReview || row.category === payout) {
      if (typeof raw.reference !== "string" || !raw.reference.trim() || raw.reference !== raw.reference.trim() ||
          refs.get(key(row,raw.reference)) !== 1 || row.external_id !== "dividend:"+raw.reference ||
          raw.ticker !== row.ticker || object(raw.instrument).ticker !== row.ticker ||
          raw.paidOn !== row.occurred_at || typeof raw.type !== "string" || !cashTypes.has(raw.type) ||
          raw.currency !== row.currency || !finite(raw.quantity) || raw.quantity <= 0 ||
          !finite(raw.amount) || raw.amount <= 0 || raw.amount !== row.amount ||
          !finite(row.amount_czk) || row.amount_czk <= 0 || row.quantity != null ||
          (row.currency === "CZK" && Math.abs(raw.amount-row.amount_czk) >= 0.005)) continue;
      resolved.set(String(row.id),{category:payout,quantity:null});
      continue;
    }
    if (row.category !== orderReview && row.category !== split && row.category !== stock) continue;
    if (row.amount !== 0 || (row.amount_czk != null && row.amount_czk !== 0)) continue;
    const order=object(raw.order), fill=object(raw.fill), w=object(fill.walletImpact);
    const instrument=object(order.instrument);
    if (!(Number.isSafeInteger(fill.id) || (typeof fill.id === "string" && fill.id.trim())) ||
        row.external_id !== "order:"+String(fill.id) || fill.filledAt !== row.occurred_at ||
        order.status !== "FILLED" || order.ticker !== row.ticker || instrument.ticker !== row.ticker ||
        typeof instrument.isin !== "string" || !/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(instrument.isin) ||
        (row.isin && row.isin !== instrument.isin) || order.currency !== row.currency || w.currency !== row.currency ||
        !Array.isArray(w.taxes) || w.taxes.length !== 0 || !finite(w.netValue) ||
        (w.realisedProfitLoss !== undefined && w.realisedProfitLoss !== 0) ||
        !finite(fill.quantity) || fill.quantity === 0 || !finite(fill.price)) continue;
    if (fill.type === "CUSTOM_STOCK_DISTRIBUTION" || fill.type === "STOCK_DISTRIBUTION") {
      if (fill.price === 0 && w.netValue === 0 && order.side === "BUY" && fill.quantity > 0) {
        resolved.set(String(row.id),{category:stock,quantity:fill.quantity});
      }
    } else if (fill.type === "STOCK_SPLIT" && fill.price > 0 && w.netValue >= 0 &&
        order.side === (fill.quantity > 0 ? "BUY" : "SELL")) {
      const k=group(row), list=groups.get(k) ?? [];
      list.push({row,units:fill.quantity,price:fill.price,net:w.netValue,isin:instrument.isin});
      groups.set(k,list);
    }
  }
  for (const [k,pair] of groups) {
    if (pair.length !== 2 || counts.get(k) !== 2) continue;
    const [out,into]=pair.sort((a,b)=>a.units-b.units);
    if (out.units >= 0 || into.units <= 0 || out.row.external_id === into.row.external_id ||
        out.row.occurred_at !== into.row.occurred_at || out.isin !== into.isin ||
        out.net !== into.net || out.row.currency !== into.row.currency ||
        !sameUnits(-out.units*out.price,into.units*into.price)) continue;
    const ratio = into.units / -out.units;
    if (ratio === 1 || !Number.isFinite(ratio) || ratio <= 0) continue;
    for (const leg of pair) resolved.set(String(leg.row.id),{category:split,quantity:leg.units});
  }
  return resolved;
}

export function repairTrading212HistoryEvents(db: DatabaseSync, accountId?: string) {
  db.exec("SAVEPOINT t212_history_events");
  try {
    const rows = db.prepare(`
      SELECT t.id,t.account_id,t.external_id,t.kind,t.category,t.flow_scope,t.occurred_at,t.currency,
        t.amount,t.amount_czk,t.asset_id,t.quantity,t.raw_json,a.external_id AS ticker,a.isin,
        ac.currency AS account_currency
      FROM transactions t JOIN accounts ac ON ac.id=t.account_id
      LEFT JOIN assets a ON a.id=t.asset_id AND a.provider='trading212'
      WHERE t.provider='trading212' AND ac.provider='trading212'
        AND (t.external_id LIKE 'dividend:%' OR t.category IN
          ('trading212_order_review','trading212_stock_split','trading212_stock_distribution'))
        AND (? IS NULL OR t.account_id=?)
    `).all(accountId ?? null,accountId ?? null);
    const choices=trading212EventDecisions(rows);
    const apply=db.prepare(`UPDATE transactions SET category=?, flow_scope=?, quantity=?,
      amount=?, amount_czk=? WHERE id=?`);
    const changedAccounts=new Set<string>();
    let changed=0;
    for (const row of rows) {
      const isOrder=row.category===orderReview || row.category===split || row.category===stock;
      const isPayout=row.category===distributionReview || row.category===payout;
      if ((!isOrder && !isPayout) || row.kind!=="adjustment") continue;
      const previous=row.category===split || row.category===stock || row.category===payout;
      if (row.flow_scope!==(previous?"internal":"unclassified")) continue;
      const decision=choices.get(String(row.id));
      if (!decision && !previous) continue;
      const category=decision?.category ?? (isOrder?orderReview:distributionReview);
      const quantity=decision?.quantity ?? null;
      const amount=isOrder?0:row.amount;
      const czk=isOrder?(decision?0:null):row.amount_czk;
      if (row.category===category && row.quantity===quantity && row.amount===amount && row.amount_czk===czk) continue;
      apply.run(category,decision?"internal":"unclassified",quantity,amount,czk,row.id);
      if (isOrder) changedAccounts.add(String(row.account_id));
      changed++;
    }
    const invalidate=db.prepare("UPDATE snapshots SET quality='partial' WHERE account_id=? AND source='reconstructed' AND quality<>'partial'");
    for (const id of changedAccounts) invalidate.run(id);
    db.exec("RELEASE t212_history_events");
    return {changed,verified:choices.size};
  } catch (error) {
    db.exec("ROLLBACK TO t212_history_events");
    db.exec("RELEASE t212_history_events");
    throw error;
  }
}
