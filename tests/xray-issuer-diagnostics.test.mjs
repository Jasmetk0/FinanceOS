import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as ishares from "../lib/xray/auto-ishares.ts";
const { ISHARES_FEEDS } = ishares;
import { SPYI_ISIN, SPYI_OFFICIAL_URL } from "../lib/xray/auto-spyi.ts";
import { VWCE_ISIN, VALL_ISIN, VANGUARD_EU_GRAPHQL_URL } from "../lib/xray/auto-vanguard.ts";
import { INVESCO_ARCHIVE_FEEDS } from "../lib/xray/auto-invesco.ts";
import { probeIssuer } from "../lib/xray/issuer-diagnostics.ts";

const now=Date.parse("2026-10-14T18:00:00Z");
const target={
  provider:"iShares",name:"iShares Core S&P 500",isin:"IE00B5BMR087",
  symbol:"SXR8",sourceUrl:"https://www.ishares.com/uk/individual/en/products/253743/ishares-core-s-p-500-ucits-etf/latest-holdings.csv",
};
const part=(i,weight=10,asOf="2026-10-13",kind="stock")=>({
  fundSymbol:"SXR8",fundIsin:target.isin,securitySymbol:"STK"+i,
  securityIsin:null,securityName:"Test company "+i,weightPct:weight,kind,
  asOf,source:"iShares official holdings (253743, positive market value; "+asOf+")",
});
const rows=(asOf="2026-10-13",weight=10)=>Array.from({length:10},(_,i)=>part(i,weight,asOf));
const fetched=(list)=>({rows:list,fetchedAt:new Date(now).toISOString(),sourceUrl:target.sourceUrl});

test("live provider probe verifies full production-valid holdings and precise composition",async()=>{
  const result=await probeIssuer(target,async()=>fetched(rows()),()=>now);
  assert.equal(result.state,"healthy");
  assert.equal(result.asOf,"2026-10-13");
  assert.equal(result.ageDays,1);
  assert.equal(result.holdings,10);
  assert.equal(result.stockPct,100);
  assert.equal(result.otherPct,0);
  assert.equal(result.uncoveredPct,0);
  assert.equal(result.sourceUrl,target.sourceUrl);
  assert.equal(result.error,null);
});

test("HTTP success with stale holdings is NEVER claimed healthy",async()=>{
  const aging=await probeIssuer(target,async()=>fetched(rows("2026-10-10")),()=>now);
  const stale=await probeIssuer(target,async()=>fetched(rows("2026-09-30")),()=>now);
  assert.equal(aging.state,"aging");
  assert.equal(aging.ageDays,4);
  assert.equal(stale.state,"stale");
  assert.equal(stale.ageDays,14);
});

test("parsed rows accounting for only 93% are marked PARTIAL not green",async()=>{
  const result=await probeIssuer(target,async()=>fetched(rows("2026-10-13",9.3)),()=>now);
  assert.equal(result.state,"partial");
  assert.equal(result.stockPct,93);
  assert.equal(result.uncoveredPct,7);
  assert.equal(result.error,null);
});

test("parser fails closed on wrong fund, future date, mixed dates and duplicate rows",async()=>{
  for(const payload of [
    rows().map((r,i)=>i===0?{...r,fundIsin:"IE00C0000000"}:r),
    rows("2026-10-15"),
    rows("2026-10-18"),
    rows().map((r,i)=>i===0?{...r,asOf:"2026-10-12"}:r),
    rows().map((r,i)=>i===0?{...r,securitySymbol:"STK1"}:r),
    rows().slice(0,2),
  ]){
    const result=await probeIssuer(target,async()=>fetched(payload),()=>now);
    assert.equal(result.state,"failed");
    assert.ok(result.error);
  }
});

test("wrong response provenance and upstream HTTP errors are explicitly failed",async()=>{
  const source=await probeIssuer(target,async()=>({
    ...fetched(rows()),sourceUrl:"https://untrusted.example.net/holdings.csv",
  }),()=>now);
  assert.equal(source.state,"failed");
  assert.match(source.error,/whitelist/);
  const timeout=await probeIssuer(target,async()=>{throw new Error("Vanguard GPX HTTP 403\nAuthorization: example");},()=>now);
  assert.equal(timeout.state,"failed");
  assert.equal(timeout.holdings,0);
  assert.equal(timeout.fetchedAt,null);
  assert.equal(timeout.error.includes("\n"),false);
});


test("issuer alternatives require exact fund allowlisting and retain actual provenance",async()=>{
  const workbook="https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appSubType=ISHARES&appType=PRODUCT_PAGE&component=fundDownloadV2&locale=en_GB&portfolioId=253743&targetSite=ishares-uk&userType=individual";
  const allowed={...target,alternateSourceUrls:[workbook]};
  const read=async()=>({...fetched(rows()),sourceUrl:workbook});
  const valid=await probeIssuer(allowed,read,()=>now);
  assert.equal(valid.state,"healthy");
  assert.equal(valid.sourceUrl,workbook);
  assert.equal(valid.holdings,10);
  assert.equal(valid.stockPct,100);
  const primary=await probeIssuer(allowed,async()=>fetched(rows()),()=>now);
  assert.equal(primary.state,"healthy");
  assert.equal(primary.sourceUrl,target.sourceUrl);
  const absent=await probeIssuer(target,read,()=>now);
  assert.equal(absent.state,"failed");
  assert.match(absent.error,/whitelist/);
  for(const sourceUrl of [
    workbook.replace("portfolioId=253743","portfolioId=251882"),
    workbook+"&unreviewed=true",
    "https://untrusted.example.net/holdings.xml",
  ]){
    const rejected=await probeIssuer(allowed,async()=>({...fetched(rows()),sourceUrl}),()=>now);
    assert.equal(rejected.state,"failed");
    assert.match(rejected.error,/whitelist/);
    assert.equal(rejected.holdings,0);
  }
  const wrongFund=await probeIssuer(allowed,async()=>({
    ...fetched(rows().map(row=>({...row,fundIsin:"IE00B4L5Y983"}))),sourceUrl:workbook,
  }),()=>now);
  assert.equal(wrongFund.state,"failed");
  assert.equal(wrongFund.holdings,0);
});

test("server diagnostics keeps the local-only boundary and explicit manual UI",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const server=read("app/api/xray/diagnostics/route.ts");
  const component=read("components/xray-issuer-diagnostics.tsx");
  const parent=read("components/xray-auto-sync.tsx");
  assert.ok(server.includes("localOnly(request)"));
  assert.ok(server.includes("const COOLDOWN_MS = 5*60*1000"));
  assert.ok(server.includes("shared.pending"));
  assert.ok(!server.includes("getXRayHoldings()"));
  assert.ok(!server.includes("credentials_enc"));
  assert.ok(component.includes('fetch("/api/xray/diagnostics"'));
  assert.ok(component.includes('method:"POST"'));
  assert.ok(parent.includes("<XRayIssuerDiagnostics />"));
});

test("actual diagnostic handler isolates every adapter and shares only its diagnostic report",async()=>{
  const source=readFileSync(new URL("../app/api/xray/diagnostics/route.ts",import.meta.url),"utf8");
  const calls=[];
  const nowMs=Date.now();
  const day=(age)=>new Date(nowMs-age*86_400_000).toISOString().slice(0,10);
  async function inspect(isin,symbol,sourceUrl,force,fetchImpl,options){
    assert.equal(force,true);
    assert.equal(fetchImpl,fetch);
    assert.deepEqual(options,{cachePolicy:"diagnostic"});
    calls.push(isin);
    // An older but valid response must be reported as stale, not rejected
    // because an application cache already contains a newer snapshot.
    const asOf=day(isin===ISHARES_FEEDS[0].isin?9:1);
    return {rows:Array.from({length:10},(_,i)=>({
      fundIsin:isin,fundSymbol:symbol,securitySymbol:"SOURCE"+i,
      securityIsin:null,securityName:"Public constituent "+i,
      weightPct:10,kind:"stock",asOf,source:"Synthetic issuer response",
    })),fetchedAt:new Date(nowMs).toISOString(),sourceUrl};
  }
  const modules={
    "next/server":{NextResponse:{json:(body,init)=>Response.json(body,init)}},
    "@/lib/server/local-only":{localOnly:()=>null},
    "@/lib/xray/auto-ishares":{...ishares,fetchIsharesHoldings:
      (feed,symbol,force,fetchImpl,options)=>inspect(feed.isin,symbol,
        feed.isin===ISHARES_FEEDS[0].isin?ishares.isharesAlternateSourceUrls(feed)[0]:feed.url,
        force,fetchImpl,options)},
    "@/lib/xray/auto-spyi":{SPYI_ISIN,SPYI_OFFICIAL_URL,fetchSpyiHoldings:
      (symbol,force,fetchImpl,options)=>inspect(SPYI_ISIN,symbol,SPYI_OFFICIAL_URL,force,fetchImpl,options)},
    "@/lib/xray/auto-vanguard":{VWCE_ISIN,VALL_ISIN,VANGUARD_EU_GRAPHQL_URL,
      fetchVwceHoldings:(symbol,force,fetchImpl,options)=>inspect(VWCE_ISIN,symbol,VANGUARD_EU_GRAPHQL_URL,force,fetchImpl,options),
      fetchVallHoldings:(symbol,force,fetchImpl,options)=>inspect(VALL_ISIN,symbol,VANGUARD_EU_GRAPHQL_URL,force,fetchImpl,options)},
    "@/lib/xray/auto-invesco":{INVESCO_ARCHIVE_FEEDS,fetchInvescoArchiveHoldings:
      (feed,symbol,force,fetchImpl,options)=>inspect(feed.isin,symbol,feed.url,force,fetchImpl,options)},
    "@/lib/xray/issuer-diagnostics":{probeIssuer},
  };
  const compiled=ts.transpileModule(source,{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
  }}).outputText;
  const exports={};
  // Isolate only module dependencies and report state. Execute the actual
  // production POST, target enumeration and cache/coalescing logic.
  new Function("require","exports","globalThis",compiled)((name)=>{
    assert.ok(Object.hasOwn(modules,name),"Unexpected import: "+name);
    return modules[name];
  },exports,{});
  const request=()=>new Request("http://127.0.0.1:3000/api/xray/diagnostics",{method:"POST"});
  const [first,shared]=await Promise.all([exports.POST(request()),exports.POST(request())]);
  const a=await first.json(),b=await shared.json();
  const expected=[...ISHARES_FEEDS.map(f=>f.isin),SPYI_ISIN,VWCE_ISIN,VALL_ISIN,
    ...INVESCO_ARCHIVE_FEEDS.map(f=>f.isin)];
  assert.deepEqual(calls,expected);
  assert.equal(first.status,200);
  assert.equal(first.headers.get("cache-control"),"private, no-store");
  assert.equal(a.sources.length,expected.length);
  assert.equal(a.failed,0);
  assert.equal(a.limited,1);
  assert.equal(a.healthy,expected.length-1);
  assert.equal(a.sources[0].state,"stale");
  assert.equal(a.sources[0].asOf,day(9));
  assert.equal(a.sources[0].sourceUrl,ishares.isharesAlternateSourceUrls(ISHARES_FEEDS[0])[0]);
  assert.equal(a.cached,false);
  assert.equal(a.shared,false);
  assert.equal(b.cached,false);
  assert.equal(b.shared,true);
  assert.deepEqual(b.sources,a.sources);
  const cached=await (await exports.POST(request())).json();
  assert.equal(cached.cached,true);
  assert.equal(cached.shared,false);
  assert.deepEqual(cached.sources,a.sources);
  assert.deepEqual(calls,expected,"report cooldown must not refetch issuer sources");
});
