/**
 * Verified public iShares UCITS holdings feeds, matched by ISIN (never ticker).
 * Trading 212 provides owned instruments/ISIN; the issuer publishes underlying
 * constituents independently. No third-party key or dynamic untrusted URL.
 *
 * Sources are explicitly allowlisted: never use arbitrary user-supplied URLs.
 */
import { parseDelimited } from "./import.ts";
import { validateXRayConstituents, type XRayConstituent } from "./engine.ts";
import { normalizedIsin, normalizedSedol } from "./security-identity.ts";
import { normalizeIssuerSector, type XRayEquitySector } from "./sector-labels.ts";
import {normalizeIssuerLocation} from "./issuer-location.ts";
import {readIsharesWorkbook, type IsharesWorkbookValuation} from "./ishares-workbook.ts";

export interface IssuerFeed {
  isin: string;
  name: string;
  productId: string;
  url: string;
}

export const ISHARES_FEEDS: readonly IssuerFeed[] = [
  { isin: "IE00B5BMR087", name: "iShares Core S&P 500 UCITS ETF (SXR8/CSPX)", productId: "253743",
    url: "https://www.ishares.com/uk/individual/en/products/253743/ishares-core-s-p-500-ucits-etf/latest-holdings.csv" },
  { isin: "IE00B4L5Y983", name: "iShares Core MSCI World UCITS ETF (IWDA/EUNL)", productId: "251882",
    url: "https://www.ishares.com/uk/professionals/en/products/251882/ishares-core-msci-world-ucits-etf/latest-holdings.csv" },
  { isin: "IE00B6R52259", name: "iShares MSCI ACWI UCITS ETF (SSAC/IUSQ)", productId: "251850",
    url: "https://www.ishares.com/uk/individual/en/products/251850/ishares-msci-all-country-world-ucits-etf/latest-holdings.csv" },
  { isin: "IE00BKM4GZ66", name: "iShares Core MSCI EM IMI UCITS ETF (EIMI/IS3N)", productId: "264659",
    url: "https://www.ishares.com/uk/individual/en/products/264659/ishares-core-msci-em-imi-ucits-etf/latest-holdings.csv" },

  // Full daily holdings verified on the official issuer pages 15 Oct 2026.
  // Both exchange ticker and country listing are deliberately irrelevant to
  // feed selection: exact ISIN is the sole identity of the issuer fund.
  { isin: "IE00BF4RFH31", name: "iShares MSCI World Small Cap UCITS ETF (WSML)", productId: "296576",
    url: "https://www.ishares.com/uk/individual/en/products/296576/ishares-msci-world-small-cap-ucits-etf/latest-holdings.csv" },
  { isin: "IE00B2QWCY14", name: "iShares S&P SmallCap 600 UCITS ETF (IUS3/ISP6)", productId: "251920",
    url: "https://www.ishares.com/uk/individual/en/products/251920/ishares-s-p-smallcap-600-ucits-etf/latest-holdings.csv" },
  { isin: "IE00BZCQB185", name: "iShares MSCI India UCITS ETF (QDV5/NDIA)", productId: "297617",
    url: "https://www.ishares.com/uk/individual/en/products/297617/ishares-msci-india-ucits-etf/latest-holdings.csv" },
  { isin: "IE000I8KRLL9", name: "iShares MSCI Global Semiconductors UCITS ETF (SEMI)", productId: "319084",
    url: "https://www.ishares.com/uk/individual/en/products/319084/ishares-msci-global-semiconductors-ucits-etf/latest-holdings.csv" },
  { isin: "IE00B1XNHC34", name: "iShares Global Clean Energy Transition UCITS ETF (INRG)", productId: "251911",
    url: "https://www.ishares.com/uk/individual/en/products/251911/ishares-global-clean-energy-ucits-etf/latest-holdings.csv" },
  { isin: "IE00B53SZB19", name: "iShares Nasdaq 100 UCITS ETF (CNDX/SXRV)", productId: "253741",
    url: "https://www.ishares.com/uk/individual/en/products/253741/ishares-nasdaq-100-ucits-etf/latest-holdings.csv" },
];

const ISIN_FEEDS = new Map(ISHARES_FEEDS.map(f => [f.isin,f]));

// Each product page explicitly advertises its reviewed download. Only funds
// with a verified workbook body/identity/completeness contract are enabled.
// URLs are not synthesized from product IDs. See the workbook contract doc.
const WORKBOOKS=[
  {
    productId:"253743",
    identity:{"isin":"IE00B5BMR087","fundName":"iShares Core S&P 500 UCITS ETF","benchmark":"S&P 500 Index","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Base Currency","includeTypeColumn":false},
    urls:Object.freeze(["https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appSubType=ISHARES&appType=PRODUCT_PAGE&component=fundDownloadV2&locale=en_GB&portfolioId=253743&targetSite=ishares-uk&userType=individual"]),
  },
  {
    productId:"251882",
    identity:{"isin":"IE00B4L5Y983","fundName":"iShares Core MSCI World UCITS ETF","benchmark":"MSCI World Index (Net)","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Fund Base Currency","includeTypeColumn":false},
    urls:Object.freeze(["https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appSubType=ISHARES&appType=PRODUCT_PAGE&component=fundDownloadV2&locale=en_GB&portfolioId=251882&targetSite=ishares-uk&userType=individual"]),
  },
  {
    productId:"251850",
    identity:{"isin":"IE00B6R52259","fundName":"iShares MSCI All Country World UCITS ETF","benchmark":"MSCI All Country World Index (Net)","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Base Currency","includeTypeColumn":false},
    urls:Object.freeze(["https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appSubType=ISHARES&appType=PRODUCT_PAGE&component=fundDownloadV2&locale=en_GB&portfolioId=251850&targetSite=ishares-uk&userType=individual"]),
  },
  {
    productId:"264659",
    identity:{"isin":"IE00BKM4GZ66","fundName":"iShares Core MSCI EM IMI UCITS ETF","benchmark":"MSCI Emerging Markets Investable Market Index (USD) (Net)","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Base Currency","includeTypeColumn":false},
    urls:Object.freeze(["https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appSubType=ISHARES&appType=PRODUCT_PAGE&component=fundDownloadV2&locale=en_GB&portfolioId=264659&targetSite=ishares-uk&userType=individual"]),
  },
  {
    productId:"296576",
    identity:{"isin":"IE00BF4RFH31","fundName":"iShares MSCI World Small Cap UCITS ETF","benchmark":"MSCI World Small Cap Index (Net)","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Base Currency","includeTypeColumn":false},
    urls:Object.freeze(["https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appSubType=ISHARES&appType=PRODUCT_PAGE&component=fundDownloadV2&locale=en_GB&portfolioId=296576&targetSite=ishares-uk&userType=individual"]),
  },
  {
    productId:"297617",
    identity:{"isin":"IE00BZCQB185","fundName":"iShares MSCI India UCITS ETF","benchmark":"MSCI India Index (Net)","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Base Currency","includeTypeColumn":false},
    urls:Object.freeze(["https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appSubType=ISHARES&appType=PRODUCT_PAGE&component=fundDownloadV2&locale=en_GB&portfolioId=297617&targetSite=ishares-uk&userType=individual"]),
  },
  {
    productId:"253741",
    identity:{"isin":"IE00B53SZB19","fundName":"iShares NASDAQ 100 UCITS ETF","benchmark":"NASDAQ 100 Index","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Fund Base Currency","includeTypeColumn":true},
    urls:Object.freeze(["https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appSubType=ISHARES&appType=PRODUCT_PAGE&component=fundDownloadV2&locale=en_GB&portfolioId=253741&targetSite=ishares-uk&userType=individual"]),
  },
] as const;
const NO_ALTERNATES:readonly string[]=Object.freeze([]);
function workbookForFeed(feed:IssuerFeed){
  if(!ISHARES_FEEDS.some(f=>f.isin===feed.isin&&f.productId===feed.productId&&f.url===feed.url))return undefined;
  return WORKBOOKS.find(workbook=>workbook.identity.isin===feed.isin&&workbook.productId===feed.productId);
}
export function isharesAlternateSourceUrls(feed:IssuerFeed):readonly string[]{
  return workbookForFeed(feed)?.urls??NO_ALTERNATES;
}

export function issuerFeedForIsin(isin: string | null | undefined): IssuerFeed | null {
  return ISIN_FEEDS.get((isin ?? "").trim().toUpperCase()) ?? null;
}

function parseDate(date: string): string {
  const m = /^(\d{1,2})\/([A-Za-z]{3,9})\/(\d{4})$/.exec(date.trim());
  if (!m) throw new RangeError("iShares neposkytuje datum holdings ve známém formátu.");
  const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
  const month = months.indexOf(m[2].toLowerCase().slice(0,3)) + 1;
  const day = Number(m[1]);
  if (month < 1 || day < 1 || day > 31) throw new RangeError("Neplatné datum složení ETF.");
  const out = m[3] + "-" + String(month).padStart(2,"0") + "-" + String(day).padStart(2,"0");
  const check = new Date(out + "T00:00:00Z");
  if (!Number.isFinite(check.valueOf()) || check.toISOString().slice(0,10) !== out) {
    throw new RangeError("Neplatné datum složení fondu.");
  }
  return out;
}

function marketNumber(text: string) {
  const v = text.replaceAll(",","").trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(v)) throw new RangeError("Neplatná tržní hodnota podkladu: " + text);
  const n = Number(v);
  if (!Number.isFinite(n)) throw new RangeError("Číslo podkladu je mimo rozsah.");
  return n;
}

export function parseIsharesHoldingsCsv(
  csv: string, feed: IssuerFeed, ownedSymbol: string,
  requirePublishedCoverage = false,
  workbookValuation?:IsharesWorkbookValuation,
): XRayConstituent[] {
  if (!csv || new TextEncoder().encode(csv).length > 8 * 1024 * 1024) {
    throw new RangeError("iShares CSV je prázdné nebo větší než 8 MB.");
  }
  const parsed = parseDelimited(csv.replace(/^\uFEFF/,""),",");
  if (parsed.length < 3 || parsed.length > 25_000 ||
      parsed[0][0].trim().toLowerCase() !== "fund holdings as of") {
    throw new RangeError("Neplatný iShares holdings soubor.");
  }
  const asOf = parseDate(parsed[0][1] ?? "");
  if(workbookValuation){
    const workbook=workbookForFeed(feed);
    if(!requirePublishedCoverage||!workbook||workbookValuation.fundIsin!==feed.isin||
        typeof workbookValuation.asOf!=="string"||parseDate(workbookValuation.asOf)!==asOf||
        workbookValuation.currency!==workbook.identity.currency||
        !Number.isFinite(workbookValuation.netAssetsOfFund)||workbookValuation.netAssetsOfFund<=0)
      throw new RangeError("Neplatná nezávislá evidence ocenění iShares workbooku.");
  }
  const names = parsed[1].map(name => name.trim().toLowerCase());
  const seenHeaders=new Set<string>();
  for(const name of names){
    if(name&&seenHeaders.has(name))
      throw new RangeError("iShares CSV obsahuje duplicitní sloupec "+(name==="type"?"Type":name)+".");
    if(name)seenHeaders.add(name);
  }
  const required = ["ticker","name","asset class","market value","exchange","location"];
  const indices = required.map(name => names.indexOf(name));
  if (indices.some(idx => idx < 0)) throw new RangeError("iShares změnil formát sloupců. Rozklad se nepoužije.");
  const [tickerIdx,nameIdx,classIdx,valueIdx,exchangeIdx,locationIdx] = indices;
  const typeIdx=names.indexOf("type");
  // The verified daily "latest-holdings.csv" currently omits both columns
  // (live-checked 15 Oct 2026). Some issuer variants may add these columns.
  // Only explicit source-supplied IDs are usable; no ticker-name guessing.
  const isinIdx=names.indexOf("isin");
  const sedolIdx=names.indexOf("sedol");
  const currencyIdx=names.indexOf("market currency");
  const sectorIdx=names.indexOf("sector");
  const weightIdx=names.indexOf("weight (%)");
  if (requirePublishedCoverage && weightIdx < 0) {
    throw new RangeError("iShares CSV chybí zveřejněné váhy pro ověření úplnosti.");
  }
  if (requirePublishedCoverage && asOf > new Date().toISOString().slice(0,10)) {
    throw new RangeError("iShares CSV má datum složení v budoucnosti.");
  }
  type Pending = { ticker:string; name:string; kind:"stock"|"other"; value:number;
    exchange:string; location:string; currency:string; isin:string|null; sedol:string|null;
    sector:XRayEquitySector|null;index:number;publishedWeight:number|null };
  const pending: Pending[] = [];
  for (let i = 2; i < parsed.length; i++) {
    const f = parsed[i];
    // The public CSV's trailing disclaimers are not constituents: fail closed
    // on any nonempty row with a mismatched structure.
    if (f.length !== names.length) throw new RangeError("Neznámý/poškozený řádek iShares CSV: "+(i+1));
    // Type is additional classification evidence, not proof of ownership.
    // A CFD/TRS (or unknown/blank supplied Type) cannot be classified as stock
    // merely from Asset Class.
    // The older schema without Type retains its established classification.
    const explicitEquityType=typeIdx<0||f[typeIdx].trim().toUpperCase()==="EQUITY";
    const kind = explicitEquityType && f[classIdx].trim().toLowerCase() === "equity" && !/\b(ETF|ISHARES)\b/i.test(f[nameIdx]) ? "stock" : "other";
    const name = f[nameIdx].trim();
    const ticker = f[tickerIdx].trim().toUpperCase();
    const value = marketNumber(f[valueIdx]);
    if (!name || !ticker) throw new RangeError("iShares podklad nemá název nebo ticker na řádku "+(i+1));
    const rawIsin=isinIdx>=0?(f[isinIdx]??"").trim(): "";
    const rawSedol=sedolIdx>=0?(f[sedolIdx]??"").trim(): "";
    const isin=kind==="stock" && rawIsin && rawIsin!=="-" ? normalizedIsin(rawIsin) : null;
    const sedol=kind==="stock" && rawSedol && rawSedol!=="-" ? normalizedSedol(rawSedol) : null;
    if(kind==="stock" && ((rawIsin && rawIsin!=="-" && !isin) ||
       (rawSedol && rawSedol!=="-" && !sedol)))
      throw new RangeError("iShares CSV obsahuje poškozený ISIN/SEDOL u akcie na řádku "+(i+1));
    pending.push({ticker,name,kind,value,exchange:f[exchangeIdx].trim(),
      location:f[locationIdx].trim(),currency:currencyIdx>=0?(f[currencyIdx]??"").trim():"",
      isin,sedol,
      sector:kind==="stock"&&sectorIdx>=0?normalizeIssuerSector(f[sectorIdx]):null,
      index:i,publishedWeight:requirePublishedCoverage ? marketNumber(f[weightIdx]??"") : null});
  }
  if (pending.length < 10) throw new RangeError("Příliš málo podkladů pro kompletní iShares ETF.");
  const positive = pending.reduce((sum,r) => sum + Math.max(0,r.value),0);
  const negative = pending.reduce((sum,r) => sum + Math.max(0,-r.value),0);
  const net=positive-negative;
  if(!Number.isFinite(positive)||!Number.isFinite(negative)||!Number.isFinite(net))
    throw new RangeError("Součet tržních hodnot iShares je mimo konečný rozsah.");
  if (!(positive > 0) || negative / positive > 0.001) {
    throw new RangeError("Fond má významné záporné expozice; bez derivátového modelu je nerozkládáme.");
  }

  // A truncated response can still have ten or more valid rows. Dividing by
  // its own market-value sum would then invent 100% coverage. In the network
  // adapter, independently check the issuer's published weights first.
  // Allow ordinary rounding but retain any reported shortfall as uncovered.
  let coverage = 100;
  if (requirePublishedCoverage) {
    const published = pending.reduce((sum,r) => sum + (r.publishedWeight ?? 0),0);
    if (!Number.isFinite(published) || published < 98 - 1e-8 || published > 102 + 1e-8) {
      throw new RangeError("Neúplné nebo nesouhlasící iShares složení: zveřejněné váhy mají součet " +
        published.toFixed(2) + " %, očekáváno 98–102 %.");
    }
    // A workbook additionally supplies independently identified whole-fund
    // assets on the same day. Reconcile the entire SIGNED market-value sum;
    // the source may never silently fall back to rounded weights if absent.
    if(workbookValuation){
      const deviation=Math.abs(net-workbookValuation.netAssetsOfFund)/workbookValuation.netAssetsOfFund;
      if(!Number.isFinite(deviation)||deviation>0.001)
        throw new RangeError("Součet tržních hodnot nesouhlasí s Net Assets of Fund do 0,1 %.");
    }
    // Cross-check the scale and the sign of the independently published
    // weights against base market values; tolerate two-decimal rounding and
    // a small positive-versus-net denominator difference.
    for (const row of pending) {
      const expected = workbookValuation
        ? (row.value/workbookValuation.netAssetsOfFund)*100
        : published * row.value / net;
      if(!Number.isFinite(expected))throw new RangeError("Očekávaná váha iShares je mimo konečný rozsah.");
      const tolerance = Math.max(0.05, Math.abs(expected) * 0.005);
      if (Math.abs((row.publishedWeight ?? 0) - expected) > tolerance) {
        throw new RangeError("iShares tržní hodnota a zveřejněná váha nesouhlasí na řádku " + (row.index+1));
      }
    }
    coverage = Math.min(100,published);
  }

  // iShares rounds the published Weight (%) to 2 decimals; exact Market
  // Value lets us preserve securities that are shown as 0.00% in the feed.
  // Denominator is total positive market value; small negatives are disclosed
  // as a limitation, NOT converted into positive stocks.
  const bySymbol = new Map<string,Set<string>>();
  for (const row of pending) {
    if (row.kind !== "stock") continue;
    if (!bySymbol.has(row.ticker)) bySymbol.set(row.ticker,new Set());
    // Same ticker and company NAME can still be different security lines on
    // different markets. A source without ISIN/SEDOL must not merge them.
    bySymbol.get(row.ticker)?.add(JSON.stringify([
      row.name.toUpperCase(),row.exchange.toUpperCase(),row.location.toUpperCase(),
      row.currency.toUpperCase(),row.isin??"",row.sedol??"",
    ]));
  }

  const source = "iShares official holdings (" + feed.productId + ", positive market value; " + asOf + ")";
  const combined = new Map<string,XRayConstituent>();
  for (const row of pending) {
    if (row.value <= 0) continue;
    const conflict = row.kind === "stock" && !row.isin && (
      row.ticker === "-" || (bySymbol.get(row.ticker)?.size ?? 0) > 1
    );
    // Some official EM IMI holdings use a literal "-" ticker for multiple
    // *different companies on the same exchange*. Exchange-only suffixes
    // collide and make a complete, legitimate feed fail validation.
    // Distinguish each ambiguous SOURCE ROW instead; never infer a ticker
    // or pretend an anonymous line is the same security as a direct share.
    const symbol = row.kind === "other" ? "OTHER-" + row.index :
      conflict ? row.ticker + "@" + row.exchange.replace(/\s+/g,"-").slice(0,30) +
        "#row" + (row.index+1) : row.ticker;
    const id = row.kind + "|" + (row.isin ? "isin:"+row.isin :
      row.sedol ? "sedol:"+row.sedol :
      symbol + "|" + (conflict ? row.name : ""));
    const previous = combined.get(id);
    const weightPct = coverage * row.value / positive;
    if (previous) {
      if(previous.securityName!==row.name)
        throw new RangeError("Jedna iShares identita označuje rozdílné akcie.");
      previous.weightPct += weightPct;
      // One ISIN must not silently merge incompatible classifications;
      // keep a single sector only if both issuer rows explicitly agree.
      if(previous.sector!==row.sector)previous.sector=null;
      if((previous.issuerLocation??null)!==(row.kind==="stock"?normalizeIssuerLocation(row.location):null))previous.issuerLocation=null;
      // If two exchange listings share an ISIN but different SEDOL, their
      // share class is the SAME; SEDOL refers to the security listing, so
      // it can no longer be represented as a unique identifier here.
      if(previous.securitySedol!==row.sedol)previous.securitySedol=null;
    } else combined.set(id,{
      fundSymbol: ownedSymbol, fundIsin: feed.isin, securitySymbol: symbol,
      securityIsin: row.isin, securitySedol:row.sedol,securityName:row.name, weightPct,
      kind:row.kind, asOf, source,
      ...(row.sector?{sector:row.sector}:{}),
      ...(row.kind==="stock"&&normalizeIssuerLocation(row.location)?{issuerLocation:normalizeIssuerLocation(row.location)}:{}),
    });
  }
  const rows=[...combined.values()];
  // Round-off can produce a negligible difference from exactly 100. If any
  // single row exceeds 100 or combined weights exceed by more than 1e-7,
  // underlying validation correctly rejects the feed.
  validateXRayConstituents(rows);
  return rows;
}

export function parseIsharesHoldingsWorkbook(xml:string,feed:IssuerFeed,symbol:string):XRayConstituent[]{
  const workbook=workbookForFeed(feed);
  if(!workbook)throw new RangeError("Neautorizovaný iShares workbook.");
  const {csv,valuation}=readIsharesWorkbook(xml,workbook.identity);
  return parseIsharesHoldingsCsv(csv,feed,symbol,true,valuation).map(row=>({
    ...row,
    // Preserve the established issuer prefix used by source diagnostics.
    // Unknown identity/location remains visible and must not be inherited
    // from an older CSV or inferred from the listing/currency.
    source:"iShares official holdings ("+feed.productId+", official workbook; positive market value; "+
      row.asOf+"; underlying ISIN/SEDOL, exchange and issuer location unavailable; ambiguous symbols identify source rows)",
  }));
}

type FetchLike = (url:string, init?:RequestInit) => Promise<Response>;
interface FeedCache { rows:XRayConstituent[]; expiresAt:number; fetchedAt:string; sourceUrl:string }
const CACHE = new Map<string,FeedCache>();
const TTL_MS = 12 * 60 * 60 * 1000;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

// Content-Length can be absent, incorrect or describe compressed bytes.
// Enforce the limit on the actual decoded HTTP stream before parsing.
async function readIssuerText(response:Response):Promise<string>{
  const bytes=response.headers.get("content-length");
  if(bytes && Number(bytes)>MAX_RESPONSE_BYTES){
    await response.body?.cancel().catch(()=>undefined);
    throw new RangeError("Soubor emitenta je větší než 8 MB.");
  }
  if(!response.body)throw new RangeError("Neplatný iShares holdings soubor.");
  const reader=response.body.getReader();
  const decoder=new TextDecoder("utf-8",{fatal:true});
  const parts:string[]=[];
  let total=0,finished=false;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done){finished=true;break;}
      total+=value.byteLength;
      if(total>MAX_RESPONSE_BYTES)throw new RangeError("Soubor emitenta je větší než 8 MB.");
      parts.push(decoder.decode(value,{stream:true}));
    }
    parts.push(decoder.decode());
    return parts.join("");
  }finally{
    if(!finished)await reader.cancel().catch(()=>undefined);
    reader.releaseLock();
  }
}

export async function fetchIsharesHoldings(
  feed: IssuerFeed, symbol: string, force = false, fetchImpl: FetchLike = fetch,
  options: { cachePolicy?: "production" | "diagnostic" } = {},
): Promise<{rows:XRayConstituent[];fetchedAt:string;cached:boolean;sourceUrl:string}> {
  if (!ISHARES_FEEDS.some(f => f.isin === feed.isin && f.url === feed.url && f.productId === feed.productId)) {
    throw new RangeError("Neautorizovaný zdroj ETF.");
  }
  const now = Date.now();
  const useCache=options.cachePolicy!=="diagnostic";
  const cached = useCache ? CACHE.get(feed.isin) : undefined;
  if (!force && cached && cached.expiresAt > now) {
    return { rows:cached.rows.map(r=>({...r,fundSymbol:symbol})),
      fetchedAt:cached.fetchedAt,cached:true,sourceUrl:cached.sourceUrl };
  }
  const request = (url:string,workbook=false) => fetchImpl(url,{
    signal:AbortSignal.timeout(15_000),
    headers:{"Accept":workbook?"application/vnd.ms-excel":"text/csv,text/plain;q=0.9","User-Agent":"FinanceOS-Portfolio-XRay/1.0"},
    // Never contact a redirect target before checking its identity. The
    // current allowlisted CSV URLs require no documented redirect chain.
    redirect:"manual",
    credentials:"omit",
    referrerPolicy:"no-referrer",
    cache:"no-store",
  });
  let sourceUrl=feed.url;
  let response=await request(sourceUrl);
  const alternate=isharesAlternateSourceUrls(feed)[0];
  // The documented primary endpoint currently returns HTTP 400. A failed
  // request may use only this fund's independently validated official URL.
  // Never turn a redirect, partial response or malformed successful CSV into
  // permission to try a different source.
  if(response.status===400&&alternate&&!response.redirected&&(!response.url||response.url===sourceUrl)){
    await response.body?.cancel().catch(()=>undefined);
    sourceUrl=alternate;
    response=await request(sourceUrl,true);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(()=>undefined);
    if(response.status>=300&&response.status<400){
      throw new Error("HTTP "+response.status+" při čtení iShares složení; neočekávané přesměrování nebylo následováno.");
    }
    const advice = [400,403].includes(response.status)
      ? "; oficiální zdroj není z tohoto síťového prostředí dostupný. Zkus kontrolu v lokální FinanceOS; příčina může být na straně emitenta nebo síťového omezení."
      : "";
    throw new Error("HTTP "+response.status+" při čtení iShares složení"+advice);
  }
  if (response.redirected || (response.url && response.url !== sourceUrl)) {
    await response.body?.cancel().catch(()=>undefined);
    throw new Error("Zdroj složení neodpovídá přesné povolené adrese iShares.");
  }
  if(response.status!==200){
    await response.body?.cancel().catch(()=>undefined);
    throw new Error("Neplatná neúplná HTTP odpověď iShares: "+response.status);
  }
  const workbook=sourceUrl!==feed.url;
  if(workbook&&response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/vnd.ms-excel"){
    await response.body?.cancel().catch(()=>undefined);
    throw new RangeError("Neplatný typ oficiálního iShares workbooku.");
  }
  const text = await readIssuerText(response);
  const rows = workbook?parseIsharesHoldingsWorkbook(text,feed,symbol):parseIsharesHoldingsCsv(text,feed,symbol,true);
  const fetchedAt = new Date().toISOString();
  // A concurrent request may have installed a newer snapshot while this
  // request was downloading. Never regress the server's last verified date.
  // Diagnostic callers inspect the actual response independently, without
  // reading, replacing or renewing the application's cached snapshots.
  if(useCache){
    const latest=CACHE.get(feed.isin);
    if(latest && latest.rows[0].asOf>rows[0].asOf){
      throw new Error("iShares vrátil starší datum složení než poslední ověřený zdroj.");
    }
    CACHE.set(feed.isin,{rows:rows.map(r=>({...r})),expiresAt:Date.now()+TTL_MS,fetchedAt,sourceUrl});
  }
  return {rows,fetchedAt,cached:false,sourceUrl};
}
