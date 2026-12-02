import { readPricedHistoryInputs } from "@/lib/server/priced-history-inputs";
import { createRevisionReadCache } from "@/lib/server/revision-read-cache";
import { getDb } from "@/lib/server/db";
import { maybeToCzk } from "@/lib/server/fx";
import { buildPricedHistorySeries } from "@/lib/shared/priced-history-series";
import { prepareHistoricalPriceRows } from "@/lib/shared/historical-price-import";
import { compareHistoricalPriceImport, requireMatchingPriceReview, fillMissingHistoricalPriceFx } from "@/lib/server/historical-price-review";

export interface HistoricalPriceRow {
  date: string;
  close: number;
  currency?: string;
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function listPriceImportAssets() {
  return getDb()
    .prepare(
      "SELECT id, provider, external_id, symbol, name, asset_class, currency FROM assets ORDER BY symbol ASC, provider ASC",
    )
    .all()
    .map((row) => ({
      id: String(row.id),
      provider: String(row.provider),
      externalId: String(row.external_id),
      symbol: String(row.symbol),
      name: String(row.name),
      assetClass: String(row.asset_class),
      currency: String(row.currency),
    }));
}

type PriceImportInput = {
  assetId: string;
  defaultCurrency?: string;
  source?: string;
  rows: HistoricalPriceRow[];
};

function preparePriceImport(input:PriceImportInput) {
  const assetId = input.assetId.trim();
  if (!assetId) throw new Error("Asset is required.");
  if (!Array.isArray(input.rows) || input.rows.length === 0) {
    throw new Error("No historical price rows were provided.");
  }
  if (input.rows.length > 25_000) {
    throw new Error("A single price import is limited to 25,000 rows.");
  }

  const db = getDb();
  const asset = db
    .prepare("SELECT id, symbol, currency FROM assets WHERE id = ?")
    .get(assetId);

  if (!asset) throw new Error("Selected asset does not exist.");

  const defaultCurrency = input.defaultCurrency || asset.currency || "USD";
  // Validate and deduplicate the entire batch before any FX request or write.
  const validated = prepareHistoricalPriceRows(input.rows, defaultCurrency);
  const source = String(input.source || "CSV import").trim() || "CSV import";
  if (!validated.rows.length) throw new Error("No valid historical prices.");
  return {db,asset,assetId,validated,source};
}

export function reviewHistoricalPrices(input:PriceImportInput){
  const {db,assetId,validated,source}=preparePriceImport(input);
  return compareHistoricalPriceImport(db,assetId,source,validated.rows).summary;
}

export async function importHistoricalPrices(input:PriceImportInput & {reviewFingerprint?:unknown;overwrite?:boolean;repairMissingFx?:boolean}){
  const {db,asset,assetId,validated,source}=preparePriceImport(input);
  const comparison=compareHistoricalPriceImport(db,assetId,source,validated.rows);
  requireMatchingPriceReview(input.reviewFingerprint,comparison.fingerprint);
  const selected=[...comparison.newRows,...(input.overwrite===true?comparison.changedRows:[])];
  const changedDates=new Set(comparison.changedRows.map(row=>row.priceDate));
  const importedAt = new Date().toISOString();
  let protectedMissingFx=0;

  const prepared: Array<{
    priceDate: string;
    close: number;
    currency: string;
    closeCzk: number | null;
  }> = [];

  // Resolve network-backed historical FX before opening a SQLite transaction.
  // This avoids holding a database write transaction across awaited HTTP calls.
  for (const row of selected) {
    const converted = await maybeToCzk(row.close, row.currency, row.priceDate);
    const closeCzk = converted !== null && Number.isFinite(converted) && converted > 0
      ? converted : null;
    // A changed existing quote must not replace prior evidence with an unpriced row.
    if(closeCzk===null&&changedDates.has(row.priceDate)){protectedMissingFx++;continue;}
    prepared.push({...row, closeCzk});
  }

  const repairPrepared:Array<{priceDate:string;close:number;currency:string;closeCzk:number}>=[];
  let repairUnavailable=0;
  if(input.repairMissingFx===true){
    for(const row of comparison.repairRows){
      const converted=await maybeToCzk(row.close,row.currency,row.priceDate);
      if(converted===null||!Number.isFinite(converted)||converted<=0){repairUnavailable++;continue;}
      repairPrepared.push({...row,closeCzk:converted});
    }
  }
  let repairedFx=0;

  const statement = db.prepare(
    "INSERT INTO asset_prices(asset_id, price_date, close, currency, close_czk, source, imported_at) VALUES(?, ?, ?, ?, ?, ?, ?) ON CONFLICT(asset_id, price_date) DO UPDATE SET close = excluded.close, currency = excluded.currency, close_czk = excluded.close_czk, source = excluded.source, imported_at = excluded.imported_at",
  );

  db.exec("BEGIN IMMEDIATE;");
  try {
    // Recheck after awaited FX and while holding the SQLite write lock.
    requireMatchingPriceReview(input.reviewFingerprint,compareHistoricalPriceImport(db,assetId,source,validated.rows).fingerprint);
    for (const row of prepared) {
      statement.run(
        assetId,
        row.priceDate,
        row.close,
        row.currency,
        row.closeCzk,
        source,
        importedAt,
      );
    }

    repairedFx=fillMissingHistoricalPriceFx(db,assetId,repairPrepared);
    db.exec("COMMIT;");
  } catch (error) {
    db.exec("ROLLBACK;");
    throw error;
  }

  const imported = prepared.length;

  return {
    assetId,
    symbol: String(asset.symbol),
    imported,
    skipped: validated.skipped,
    duplicates: validated.duplicates,
    unchanged: comparison.summary.unchanged-repairedFx,
    repairedFx,
    repairUnavailable,
    remainingRepairableFx:comparison.summary.repairableFx-repairedFx,
    preservedChanged: (input.overwrite===true?0:comparison.summary.changedCount)+protectedMissingFx,
    protectedMissingFx,
    overwritten: prepared.filter(row=>changedDates.has(row.priceDate)).length,
    missingFx: prepared.filter(row => row.closeCzk === null).length,
    totalRows: input.rows.length,
  };
}

export function getPriceCoverage(db=getDb()) {
  return db
    .prepare(
      "SELECT a.id, a.provider, a.symbol, a.name, a.asset_class, COUNT(p.id) AS price_count, MIN(p.price_date) AS first_price, MAX(p.price_date) AS last_price, SUM(CASE WHEN p.close_czk IS NULL THEN 1 ELSE 0 END) AS missing_czk FROM assets a LEFT JOIN asset_prices p ON p.asset_id = a.id GROUP BY a.id, a.provider, a.symbol, a.name, a.asset_class HAVING price_count > 0 ORDER BY a.symbol ASC, a.provider ASC",
    )
    .all()
    .map((row) => ({
      assetId: String(row.id),
      provider: String(row.provider),
      symbol: String(row.symbol),
      name: String(row.name),
      assetClass: String(row.asset_class),
      priceCount: num(row.price_count),
      firstPrice: row.first_price ? String(row.first_price) : null,
      lastPrice: row.last_price ? String(row.last_price) : null,
      missingCzk: num(row.missing_czk),
    }));
}

function buildPricedHoldingsHistory(db:ReturnType<typeof getDb>) {

  const {eventsByAsset,priceByAssetDate,excludedAssetIds}=readPricedHistoryInputs(db);
  const dates=new Set<string>();
  for(const prices of priceByAssetDate.values())for(const date of prices.keys())dates.add(date);
  const priceDates=[...dates].sort();
  const series=buildPricedHistorySeries(priceDates,eventsByAsset,priceByAssetDate);
  return {series,assetCoverage:getPriceCoverage(db),excludedAssetIds:[...excludedAssetIds].sort()};
}

// This reconstruction depends only on recorded prices and transactions, not wall time.
const cachedPricedHistory=createRevisionReadCache(buildPricedHoldingsHistory);
export function reconstructPricedHoldingsHistory(){
 return cachedPricedHistory(getDb(),"recorded-prices");
}
