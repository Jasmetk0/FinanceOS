/**
 * Pure provider history decisions, independent of SQLite and networking.
 * Page cursor values are committed separately, after transaction persistence.
 */

/** @param {string} cursorEnd @param {string} firstDate @param {number} windowDays */
export function trading212BackfillWindow(cursorEnd, firstDate, windowDays = 364) {
  const endMs = Date.parse(cursorEnd);
  const firstMs = Date.parse(firstDate);
  if (!Number.isFinite(endMs) || !Number.isFinite(firstMs) ||
      !Number.isInteger(windowDays) || windowDays < 1 || windowDays > 366) {
    throw new RangeError("Invalid Trading 212 export history window.");
  }
  if (endMs <= firstMs) return null;
  return {
    timeFrom: new Date(Math.max(firstMs, endMs - windowDays * 86_400_000)).toISOString(),
    timeTo: new Date(endMs).toISOString(),
  };
}

/**
 * @param {{ kind: string; flowScope: string; apiCashComplete: boolean;
 *   possibleCoarseMatch: boolean; }} input
 */
export function canPromoteTrading212ExportCash(input) {
  return input.apiCashComplete && !input.possibleCoarseMatch &&
    input.flowScope === "external" &&
    ["deposit", "withdrawal", "income"].includes(input.kind);
}

// Persisted windows are produced by toISOString(). Reject rolled-over dates,
 // offset variants and malformed values instead of comparing arbitrary text.
 /** @param {unknown} value */
export function trading212CanonicalUtc(value){
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))return false;
  const ms=Date.parse(value);
  return Number.isFinite(ms)&&new Date(ms).toISOString()===value;
}

/** Generated historical windows stop exactly at the configured floor.
 * @param {unknown} cursor @param {string} floor */
export function trading212BackfillComplete(cursor, floor) {
  return trading212CanonicalUtc(cursor)&&trading212CanonicalUtc(floor)&&cursor===floor;
}

/** A completion marker alone is not proof of an audited window chain.
 * @param {(key:string)=>unknown} readState */
export function trading212ExportBackfillComplete(readState){
  return readState("card_export_backfill_version")==="v3"&&
    readState("card_export_backfill_complete_v3")==="true"&&
    trading212BackfillComplete(readState("card_export_backfill_end_v3"),"2015-01-01T00:00:00.000Z");
}

/** A previous successful audit does not establish completeness while either
 * stream still has unprocessed pages. Only absent cursor values are clear.
 * @param {{complete: unknown, historicalCursor: unknown, recentCursor: unknown}} state
 */
export function trading212CashTraversalComplete(state) {
  return state.complete === "true" &&
    state.historicalCursor === null &&
    state.recentCursor === null;
}

/** Apply the same strict traversal decision to each independent stream.
 * Readers represent an absent database key as null or undefined. An empty
 * string is present invalid evidence, not proof of completed traversal.
 * @param {(key:string)=>unknown} readState
 * @param {readonly ("orders"|"dividends"|"cash")[]} streams
 */
export function trading212HistoryTraversalComplete(readState,streams){
  return streams.length>0&&streams.every(stream=>{
    const prefix="history_v3:"+stream+":";
    return trading212CashTraversalComplete({
      complete:readState(prefix+"complete"),
      historicalCursor:readState(prefix+"cursor")??null,
      recentCursor:readState(prefix+"recent_cursor")??null,
    });
  });
}

/** A coarse API row can be enriched by at most one identified CSV movement.
 * Replaying the same CSV ID is safe. Unknown or conflicting claims are
 * deliberately not overwritten; this is not proof of economic identity.
 * @param {unknown} raw
 * @param {string} csvId
 */
export function canClaimTrading212CashRow(raw,csvId){
  if(typeof csvId!=="string"||!csvId.trim())return false;
  let value;
  if(raw===null||raw===undefined||raw==="")value={};
  else if(typeof raw==="string"){
    try{value=JSON.parse(raw);}catch{return false;}
  }else value=raw;
  if(!value||typeof value!=="object"||Array.isArray(value))return false;
  if(!Object.hasOwn(value,"financeOsCardExport"))return true;
  const claim=value.financeOsCardExport;
  return !!claim&&typeof claim==="object"&&!Array.isArray(claim)&&claim.csvId===csvId;
}
