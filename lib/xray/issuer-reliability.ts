import { validateXRayConstituents, type XRayConstituent } from "./engine.ts";

export type IssuerSourceKind = "official" | "third-party-archive" | "proxy-model";
export interface IssuerSnapshotSource {
  url:string;
  kind?:IssuerSourceKind;
}

export interface IssuerFundStatus {
  isin: string;
  symbol: string;
  status: "ok" | "error" | "unsupported";
  /** SPYI used ONLY as a source of security identities, not an owned fund. */
  identityOnly?: boolean;
  bridgePairs?: number;
  asOf?: string;
  fetchedAt?: string;
  cached?: boolean;
  holdings?: number;
  sourceUrl?: string;
  sourceKind?: IssuerSourceKind;
  /** Provenance of the rows actually used, independent of the last attempt.
   * Undefined is legacy metadata; null means no source URL was established. */
  usedSource?: IssuerSnapshotSource | null;
  error?: string;
}

export const ISSUER_FRESH_DAYS = 3;
export const ISSUER_OLD_DAYS = 7;

export function issuerKey(isin: string | null | undefined) {
  return (isin ?? "").trim().toUpperCase();
}

/** A reference dictionary is not an owned fund composition. Use the same
 * role predicate for live rows, fallbacks and persisted snapshots. */
export function issuerRowMatchesRole(row:XRayConstituent,identityOnly:boolean|undefined){
  return typeof row.source==="string"&&row.source.endsWith("; identity-only reference")===(identityOnly===true);
}
/** Cached data must carry its original download clock. Missing or
 * invalid cache metadata must not renew a group's validity. */
export function issuerDownloadClock(fund:IssuerFundStatus,now:number){
  if(!Number.isFinite(now)||(fund.cached!==undefined&&typeof fund.cached!=="boolean"))
    throw new RangeError("Neplatný čas stažení emitenta.");
  if(fund.cached!==true)return now;
  const time=typeof fund.fetchedAt==="string"?Date.parse(fund.fetchedAt):NaN;
  if(!Number.isFinite(time)||time>now+60_000)
    throw new RangeError("Neplatný čas stažení emitenta.");
  return Math.min(time,now);
}
function validDay(day: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(day + "T00:00:00.000Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day ? ms : null;
}

export function classifyIssuerDate(
  day: string | null | undefined, nowMs: number,
): { state: "fresh" | "aging" | "stale" | "unknown" | "future"; ageDays: number | null } {
  if (!Number.isFinite(nowMs)) throw new RangeError("Neplatný čas kontroly.");
  const time = validDay(day ?? "");
  if (time === null) return { state: "unknown", ageDays: null };
  const nowDay = Math.floor(nowMs / 86_400_000) * 86_400_000;
  const days = Math.round((nowDay - time) / 86_400_000);
  if (days < -1) return { state: "future", ageDays: days };
  if (days <= ISSUER_FRESH_DAYS) return { state: "fresh", ageDays: Math.max(0, days) };
  return { state: days <= ISSUER_OLD_DAYS ? "aging" : "stale", ageDays: days };
}

export interface ReconciledIssuerRows {
  rows: XRayConstituent[];
  retainedIsins: string[];
  /** The publisher returned a valid but OLDER holdings date than we already had. */
  regressedIsins: string[];
}

/**
 * A failed vendor refresh MUST NOT erase previously validated holdings.
 * Conversely, a successful refresh must replace the whole fund atomically,
 * never mix different dates/issuer snapshots for the same ISIN.
 *
 * Only still-held fund ISINs and explicitly requested identity-reference sources survive. A sold fund does
 * not remain indefinitely cached as if it were held.
 */
export function reconcileIssuerRows(
  previous: XRayConstituent[],
  incoming: XRayConstituent[],
  funds: IssuerFundStatus[],
  nowMs=Date.now(),
): ReconciledIssuerRows {
  if (!Number.isFinite(nowMs)) throw new RangeError("Neplatný čas kontroly emitenta.");
  validateXRayConstituents(previous);
  validateXRayConstituents(incoming);
  if (!Array.isArray(funds) || funds.length > 200) throw new RangeError("Neplatný seznam ETF zdrojů.");
  const statuses = new Map<string, IssuerFundStatus>();
  for (const item of funds) {
    const key = typeof item?.isin==="string"?issuerKey(item.isin):"";
    if (!/^[A-Z]{2}[A-Z0-9]{10}$/.test(key) || statuses.has(key) ||
        !["ok","error","unsupported"].includes(item.status) ||
        (item.identityOnly!==undefined&&typeof item.identityOnly!=="boolean")) {
      throw new RangeError("Duplicitní nebo chybný zdroj ETF.");
    }
    statuses.set(key, item);
  }
  const next = new Map<string,XRayConstituent[]>();
  for (const row of incoming) {
    const key = issuerKey(row.fundIsin);
    const source = statuses.get(key);
    if (!source || source.status !== "ok") throw new RangeError("Podklad bez úspěšně ověřeného ETF zdroje.");
    if (!issuerRowMatchesRole(row,source.identityOnly)) throw new RangeError("Nesouhlasí identifikační role podkladu ETF.");
    if (source.asOf && source.asOf !== row.asOf) throw new RangeError("Nesouhlasí datum emitenta a podkladu.");
    const group = next.get(key) ?? [];
    group.push(row);
    next.set(key, group);
  }
  const backup = new Map<string,XRayConstituent[]>();
  for (const row of previous) {
    const key = issuerKey(row.fundIsin);
    if (!key) continue;
    const group=backup.get(key) ?? [];
    group.push(row);
    backup.set(key,group);
  }
  const output: XRayConstituent[] = [];
  const retainedIsins: string[] = [];
  const regressedIsins: string[] = [];
  for (const [key, fund] of statuses) {
    // A fund that changes from unowned identity-only reference to a real
    // owned SPYI fund (or vice versa) must not inherit an old cache group
    // under the opposite semantic role during an outage/issuer rollback.
    const saved=backup.get(key);
    if(saved?.length) {
      if(!saved.every(r=>issuerRowMatchesRole(r,fund.identityOnly)))backup.delete(key);
    }
    if (fund.status === "ok") {
      issuerDownloadClock(fund,nowMs);
      const rows = next.get(key);
      if (!rows?.length) throw new RangeError("Zdroj ohlásil úspěch, ale nevrátil žádné podklady.");
      const seenDates = new Set(rows.map(r=>r.asOf));
      if (seenDates.size !== 1) throw new RangeError("Zdroj obsahuje více dat složení.");
      // A response must describe one coherent snapshot, not rows mixed
      // between issuer publications or economic exposure models.
      if (!rows[0].source.trim() || rows.some(r=>r.source!==rows[0].source ||
          (r.exposureBasis??"fund-holdings")!==(rows[0].exposureBasis??"fund-holdings"))) {
        throw new RangeError("Zdroj obsahuje nejednotný původ nebo model složení.");
      }
      if (fund.holdings!==undefined && (!Number.isSafeInteger(fund.holdings) || fund.holdings!==rows.length)) {
        throw new RangeError("Nesouhlasí počet podkladů emitenta.");
      }
      const incomingDate = rows[0].asOf;
      if (validDay(incomingDate) === null || classifyIssuerDate(incomingDate,nowMs).state==="future") {
        throw new RangeError("Emitent nevrátil platné datum složení fondu.");
      }
      const previous = backup.get(key);
      const savedDates = new Set(previous?.map(r=>r.asOf)??[]);
      // Do not let a lagging CDN, issuer rollback, or out-of-order HTTP
      // response downgrade a fund already checked against newer data.
      // Compare whole ISO calendar days, not the HTTP download timestamp.
      if (previous?.length && savedDates.size === 1 &&
          validDay(previous[0].asOf) !== null && incomingDate < previous[0].asOf) {
        output.push(...previous);
        retainedIsins.push(key);
        regressedIsins.push(key);
      } else {
        output.push(...rows);
      }
    } else {
      const rows = backup.get(key);
      if (rows?.length) {
        output.push(...rows);
        retainedIsins.push(key);
      }
    }
  }
  validateXRayConstituents(output);
  return { rows: output, retainedIsins, regressedIsins };
}


/** Keep the strict single-fund reconciliation contract, but isolate malformed
 * snapshots whose fund identity is unambiguous. A malformed envelope (unknown
 * fund, duplicate status, or invalid previous cache) still fails closed. */
export function reconcileIssuerRowsIndependently(
  previous:XRayConstituent[], incoming:XRayConstituent[],
  funds:IssuerFundStatus[], nowMs=Date.now(),
):ReconciledIssuerRows & {funds:IssuerFundStatus[]} {
  if(!Number.isFinite(nowMs))throw new RangeError("Neplatný čas kontroly emitenta.");
  validateXRayConstituents(previous);
  if(!Array.isArray(incoming)||incoming.length>200_000||!Array.isArray(funds)||funds.length>200)
    throw new RangeError("Neplatný seznam ETF zdrojů.");
  const statuses=new Map<string,IssuerFundStatus>();
  for(const fund of funds){
    const key=typeof fund?.isin==="string"?issuerKey(fund.isin):"";
    if(!/^[A-Z]{2}[A-Z0-9]{10}$/.test(key)||statuses.has(key)||
       typeof fund.symbol!=="string"||!["ok","error","unsupported"].includes(fund.status)||
       (fund.identityOnly!==undefined&&typeof fund.identityOnly!=="boolean"))
      throw new RangeError("Duplicitní nebo chybný zdroj ETF.");
    statuses.set(key,fund);
  }
  const groups=new Map<string,XRayConstituent[]>();
  const saved=new Map<string,XRayConstituent[]>();
  function add(map:Map<string,XRayConstituent[]>,key:string,row:XRayConstituent){
    const group=map.get(key);
    if(group)group.push(row);else map.set(key,[row]);
  }
  for(const row of incoming){
    if(!row||typeof row.fundIsin!=="string"||!statuses.has(issuerKey(row.fundIsin)))
      throw new RangeError("Podklad bez jednoznačného ETF zdroje.");
    add(groups,issuerKey(row.fundIsin),row);
  }
  for(const row of previous)add(saved,issuerKey(row.fundIsin),row);
  const output:ReconciledIssuerRows & {funds:IssuerFundStatus[]}={
    rows:[],retainedIsins:[],regressedIsins:[],funds:[],
  };
  for(const [key,fund] of statuses){
    const before=saved.get(key)??[],candidate=groups.get(key)??[];
    let result:ReconciledIssuerRows;
    let effective=fund;
    try{
      result=reconcileIssuerRows(before,candidate,[fund],nowMs);
    }catch(error){
      if(!(error instanceof RangeError))throw error;
      effective={isin:fund.isin,symbol:fund.symbol,status:"error",
        identityOnly:fund.identityOnly,sourceKind:fund.sourceKind,
        error:"Neplatné nebo neúplné složení ETF; poslední ověřená data jsou zachována, pokud jsou dostupná."};
      result=reconcileIssuerRows(before,[],[effective],nowMs);
    }
    output.rows.push(...result.rows);
    output.retainedIsins.push(...result.retainedIsins);
    output.regressedIsins.push(...result.regressedIsins);
    output.funds.push(effective);
  }
  validateXRayConstituents(output.rows);
  return output;
}


/** Present the composition actually used by X-Ray, independently of the
 * last attempted download. A successful response may have been rejected
 * as a date regression, or may itself originate from the server cache. */
export function describeIssuerCoverage(
  funds:readonly IssuerFundStatus[], rows:readonly XRayConstituent[],
  retainedIsins:readonly string[], regressedIsins:readonly string[],
  showingSaved:boolean, nowMs:number,
){
  const retained=new Set(retainedIsins.map(issuerKey));
  const regressed=new Set(regressedIsins.map(issuerKey));
  const groups=new Map<string,{count:number;dates:Set<string>;sources:Set<string>}>();
  for(const row of rows){
    const key=issuerKey(row.fundIsin);
    if(!key)continue;
    const group=groups.get(key)??{count:0,dates:new Set<string>(),sources:new Set<string>()};
    group.count++;
    group.dates.add(row.asOf??"");
    group.sources.add(row.source);
    groups.set(key,group);
  }
  return funds.map(fund=>{
    const key=issuerKey(fund.isin);
    const group=groups.get(key);
    const asOf=group?.dates.size===1?[...group.dates][0]||null:null;
    const source=group?.sources.size===1?[...group.sources][0]||null:null;
    const freshness=classifyIssuerDate(asOf,nowMs);
    const origin=!group?"missing" as const:
      regressed.has(key)?"regressed" as const:
      showingSaved||retained.has(key)||fund.status!=="ok"?"retained" as const:
      fund.cached===true?"server-cache" as const:"download" as const;
    const usedSource=group?fund.usedSource:null;
    return {fund,asOf,source,sourceUrl:usedSource?.url??null,sourceKind:usedSource?.kind,
      count:group?.count??0,freshness,origin,
      issue:origin!=="download"||freshness.state!=="fresh"};
  });
}
