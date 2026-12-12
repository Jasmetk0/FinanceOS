import type {DatabaseSync} from "node:sqlite";
import {canClaimTrading212CashRow} from "../shared/trading212-history-coverage.mjs";

/** Read-only matching over the actual SQLite ledger. Caller owns the update. */
function nearestUnambiguousCandidate(
  candidates: Array<Record<string, unknown>>,
  occurredAt: string,
) {
  if (candidates.length === 1) return candidates[0];
  if (candidates.length < 2) return null;

  const firstAt = new Date(String(candidates[0].occurred_at)).getTime();
  const secondAt = new Date(String(candidates[1].occurred_at)).getTime();
  const target = new Date(occurredAt).getTime();
  const firstDistance = Math.abs(firstAt - target);
  const secondDistance = Math.abs(secondAt - target);

  // Only pick the nearest row when it is materially closer. Equal/similar
  // candidates remain unresolved instead of attaching provider metadata to the
  // wrong cash movement.
  return firstDistance + 60 * 60 * 1000 < secondDistance
    ? candidates[0]
    : null;
}

export function findExistingTrading212CashTransaction(
  db: DatabaseSync,
  accountId: string,
  id: string,
  classification: {kind:string;category:string},
  occurredAt: string | null,
  signedAmount: number,
  currency: string,
  amountCzk: number | null,
) {
  if (!id.trim() || !occurredAt) return null;
  const instant = Date.parse(occurredAt);
  if (!Number.isFinite(signedAmount) || !Number.isFinite(instant) || !/^[A-Z]{3}$/.test(currency)) return null;
  // A CSV may distinguish a deposit, a refund and a reward. It must not
  // reverse the direction of a withdrawal or overwrite another amount.
  const cash = ["deposit","withdrawal","income","transfer"].includes(classification.kind);
  const agrees = (row: Record<string,unknown>, allowLegacyCzk = false) => {
    if (!cash) return true;
    if (!String(row.external_id).startsWith("cash:")) return false;
    const at = Date.parse(String(row.occurred_at));
    if (!Number.isFinite(at) || Math.abs(at-instant) > 36*3600000) return false;
    const amount = row.amount;
    if (typeof amount !== "number" || !Number.isFinite(amount)) return false;
    if (row.kind === "withdrawal" ? signedAmount >= 0 :
        row.kind === "deposit" ? signedAmount <= 0 : Math.sign(amount) !== Math.sign(signedAmount)) return false;
    if (String(row.currency).toUpperCase() !== currency) {
      // Only a legacy CZK-denominated row can lack native foreign units.
      return allowLegacyCzk && row.currency === "CZK" && amountCzk !== null &&
        typeof row.amount_czk === "number" && Number.isFinite(row.amount_czk) &&
        Math.abs(Math.abs(row.amount_czk)-Math.abs(amountCzk)) < 0.005 &&
        Math.abs(Math.abs(amount)-Math.abs(row.amount_czk)) < 0.005;
    }
    return Math.abs(Math.abs(amount)-Math.abs(signedAmount)) < 0.005;
  };
  // A replay of an already enriched CSV ID must not move its claim to a
  // newly imported, closer candidate. Multiple old claims require review.
  const prior = id.trim() ? db.prepare(
    "SELECT * FROM transactions WHERE provider='trading212' AND account_id=? " +
    "AND external_id NOT LIKE 'card-export:%' " +
    "AND CASE WHEN json_valid(raw_json) THEN json_extract(raw_json,'$.financeOsCardExport.csvId') ELSE NULL END = ? LIMIT 2"
  ).all(accountId,id) : [];
  if(prior.length>1)return null;
  if (id) {
    const exact = db
      .prepare(
        "SELECT * FROM transactions WHERE provider = 'trading212' " +
          "AND account_id = ? AND external_id = ? LIMIT 1",
      )
      .get(accountId, "cash:" + id);
    if (exact) return agrees(exact,true) && (!prior.length || prior[0].id===exact.id) && canClaimTrading212CashRow(exact.raw_json,id) ? exact : null;
    if(prior.length===1)return agrees(prior[0],true) && canClaimTrading212CashRow(prior[0].raw_json,id) ? prior[0] : null;
  }

  const kindCandidates =
    classification.category === "card_cashback"
      ? ["deposit", "withdrawal", "income"]
      : classification.kind === "transfer"
        // The superficial history endpoint may expose an Invest↔CFD movement
        // as a generic deposit/withdrawal. The richer CSV label is allowed to
        // upgrade that row to an internal transfer when date+amount identify
        // exactly one candidate.
        ? ["transfer", "deposit", "withdrawal"]
        : classification.kind === "income"
          ? ["deposit", "income"]
          : [classification.kind];
  const placeholders = kindCandidates.map(() => "?").join(",");

  // Match the provider's native/account-currency amount first. The previous
  // implementation compared independently converted CZK values with a 0.02 Kč
  // tolerance. Historical FX rounding made legitimate CSV rows miss their
  // coarse API counterparts, leaving real deposits unresolved.
  const nativeTolerance = Math.max(0.02, Math.abs(signedAmount) * 0.000001);
  const nativeCandidates = db
    .prepare(
      "SELECT * FROM transactions WHERE provider = 'trading212' AND account_id = ? " +
        `AND kind IN (${placeholders}) ` +
        "AND julianday(occurred_at) BETWEEN julianday(?) - 1.5 AND julianday(?) + 1.5 " +
        "AND external_id NOT LIKE 'card-export:%' " +
        "AND amount IS NOT NULL " +
        "AND UPPER(currency) = UPPER(?) " +
        "AND ABS(ABS(amount) - ?) <= ? " +
        "ORDER BY ABS(julianday(occurred_at) - julianday(?)) ASC LIMIT 2",
    )
    .all(
      accountId,
      ...kindCandidates,
      occurredAt,
      occurredAt,
      currency,
      Math.abs(signedAmount),
      nativeTolerance,
      occurredAt,
    );
  const nativeMatch = nearestUnambiguousCandidate(
    nativeCandidates as Array<Record<string, unknown>>,
    occurredAt,
  );
  // Never downgrade ambiguous native evidence to a CZK-only guess.
  // Rank all candidates before checking claims; excluding a claimed row
  // first could incorrectly attach this CSV movement to a weaker match.
  if (nativeCandidates.length) {
    if (nativeMatch && !agrees(nativeMatch)) return null;
    return nativeMatch && canClaimTrading212CashRow(nativeMatch.raw_json,id) ? nativeMatch : null;
  }

  if (amountCzk === null) return null;

  // CZK is only a fallback for legacy rows whose native currency metadata is
  // incomplete. Allow ordinary rounding noise, but keep the time/kind guards
  // and ambiguity check so unrelated transactions cannot be merged.
  const czkTolerance = Math.max(0.5, Math.abs(amountCzk) * 0.00001);
  const czkCandidates = db
    .prepare(
      "SELECT * FROM transactions WHERE provider = 'trading212' AND account_id = ? " +
        `AND kind IN (${placeholders}) ` +
        "AND julianday(occurred_at) BETWEEN julianday(?) - 1.5 AND julianday(?) + 1.5 " +
        "AND external_id NOT LIKE 'card-export:%' " +
        "AND amount_czk IS NOT NULL " +
        "AND ABS(ABS(amount_czk) - ?) <= ? " +
        "ORDER BY ABS(julianday(occurred_at) - julianday(?)) ASC LIMIT 2",
    )
    .all(
      accountId,
      ...kindCandidates,
      occurredAt,
      occurredAt,
      Math.abs(amountCzk),
      czkTolerance,
      occurredAt,
    );

  const czkMatch = nearestUnambiguousCandidate(
    czkCandidates as Array<Record<string, unknown>>,
    occurredAt,
  );
  if (czkMatch && !agrees(czkMatch,true)) return null;
  return czkMatch && canClaimTrading212CashRow(czkMatch.raw_json,id) ? czkMatch : null;
}

/** A rejected exact or prior identity match must not become an independent
 * cash entry merely because its amount/date falls outside the fuzzy window. */
export function hasTrading212CashIdentityEvidence(db:DatabaseSync,accountId:string,csvId:string):boolean{
 if(!csvId.trim())return false;
 return Boolean(db.prepare(
  "SELECT 1 FROM transactions WHERE provider='trading212' AND account_id=? " +
  "AND external_id NOT LIKE 'card-export:%' AND (external_id=? OR " +
  "CASE WHEN json_valid(raw_json) THEN json_extract(raw_json,'$.financeOsCardExport.csvId') ELSE NULL END = ?) LIMIT 1"
 ).get(accountId,"cash:"+csvId,csvId));
}
