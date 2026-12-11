import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  issuerFeedForIsin, ISHARES_FEEDS, parseIsharesHoldingsCsv, fetchIsharesHoldings,
} from "../lib/xray/auto-ishares.ts";
import { combineConstituentSources } from "../lib/xray/auto-merge.ts";
import { calculateXRay } from "../lib/xray/engine.ts";

const feed=ISHARES_FEEDS[0];
const header="Fund Holdings as of,\"13/Oct/2026\"\n"+
  "Ticker,Name,Sector,Asset Class,Market Value,Weight (%),Notional Value,Shares,Price,Location,Exchange,Market Currency\n";
const equity=(ticker, name, market, exchange="NASDAQ", location="United States")=>
  '"'+ticker+'","'+name+'","Information Technology","Equity","'+market+'","0.00","'+market+'","1.00","1.00","'+location+'","'+exchange+'","USD"\n';
const other=(ticker,name,market,kind="Cash")=>
  '"'+ticker+'","'+name+'","Cash and/or Derivatives","'+kind+'","'+market+'","0.00","'+market+'","1.00","1.00","United States","-","USD"\n';
const csv=header +
  equity("MSFT","MICROSOFT","400.00")+
  equity("NVDA","NVIDIA","200.00")+
  equity("AAPL","APPLE","100.00")+
  equity("AMZN","AMAZON","50.00")+
  equity("META","META PLATFORMS","50.00")+
  equity("GOOG","ALPHABET CLASS C","40.00")+
  equity("GOOGL","ALPHABET CLASS A","40.00")+
  equity("AMD","ADVANCED MICRO DEVICES","20.00")+
  equity("ORCL","ORACLE","20.00")+
  equity("TSLA","TESLA","20.00")+
  other("USD","USD CASH","40.00")+
  other("EUR","EUR/USD","-0.01","FX");

const holder=(id,symbol,kind,valueCzk,isin)=>({
  id,symbol,name:symbol,assetClass:kind,isin:isin??null,canonicalKey:null,
  valueCzk,quantity:1,accountName:"Invest",provider:"trading212"
});

test("fund selection is ISIN-only and cannot collide across trading venues",()=>{
  assert.equal(issuerFeedForIsin("ie00b5bmr087")?.productId,"253743");
  assert.equal(issuerFeedForIsin("IE00B4L5Y983")?.productId,"251882");
  assert.equal(issuerFeedForIsin("IE00B6R52259")?.productId,"251850");
  assert.equal(issuerFeedForIsin("IE00BKM4GZ66")?.productId,"264659");
  assert.equal(issuerFeedForIsin("IE00BF4RFH31")?.productId,"296576");
  assert.equal(issuerFeedForIsin("IE00B2QWCY14")?.productId,"251920");
  assert.equal(issuerFeedForIsin("IE00BZCQB185")?.productId,"297617");
  assert.equal(issuerFeedForIsin("IE000I8KRLL9")?.productId,"319084");
  assert.equal(issuerFeedForIsin("IE00B1XNHC34")?.productId,"251911");
  assert.equal(issuerFeedForIsin("IE00B53SZB19")?.productId,"253741");
  assert.equal(issuerFeedForIsin("ie00bf4rfh31")?.isin,"IE00BF4RFH31");
  assert.equal(issuerFeedForIsin("IE00BK5BQT80"),null);
  assert.equal(issuerFeedForIsin(""),null);
});

test("iShares official CSV uses precise market value instead of rounded 0.00% weights",()=>{
  const rows=parseIsharesHoldingsCsv(csv,feed,"SXR8");
  const msft=rows.find(r=>r.securitySymbol==="MSFT");
  const cash=rows.find(r=>r.securitySymbol.startsWith("OTHER-"));
  assert.equal(rows.length,11);
  assert.equal(rows[0].asOf,"2026-10-13");
  assert.equal(rows[0].fundIsin,feed.isin);
  assert.ok(msft.weightPct>39 && msft.weightPct<41);
  assert.equal(cash.kind,"other");
  assert.ok(Math.abs(rows.reduce((n,r)=>n+r.weightPct,0)-100)<1e-7);
  const portfolio=calculateXRay([
    holder("etf","SXR8","etf",1000,feed.isin),
    holder("stock","MSFT","stock",300,"US5949181045"),
  ],rows);
  assert.equal(portfolio.denominatorCzk,1300);
  assert.ok(portfolio.mappedCzk<1300);
  assert.ok(portfolio.mappedCzk>1250);
  assert.ok(Math.abs(portfolio.mappedCzk+portfolio.unallocatedCzk-1300)<1e-6);
  assert.ok(portfolio.exposures.find(e=>e.ticker==="MSFT").viaFundsCzk>390);
});

test("issuer reader keeps distinct equity identities when same ticker has different companies",()=>{
  const rewritten=csv.replace(equity("ORCL","ORACLE","20.00"),
    equity("SAP","SAP SE","10.00","Xetra","Germany")+
    equity("SAP","SAPUTO","10.00","Toronto Stock Exchange","Canada"));
  const rows=parseIsharesHoldingsCsv(rewritten,feed,"SXR8");
  const sap=rows.filter(r=>r.securitySymbol.startsWith("SAP@"));
  assert.equal(sap.length,2);
  assert.notEqual(sap[0].securitySymbol,sap[1].securitySymbol);
});

test("real EM IMI feed can distinguish unrelated equity rows with issuer ticker '-'",()=>{
  const altered=csv.replace(equity("ORCL","ORACLE","20.00"),
    equity("-","HEG LTD","10.00","National Stock Exchange Of India","India")+
    equity("-","IGL SPIRITS LTD","10.00","National Stock Exchange Of India","India"));
  const r=parseIsharesHoldingsCsv(altered,ISHARES_FEEDS[3],"EIMI");
  const unnamed=r.filter(x=>x.securitySymbol.startsWith("-@"));
  assert.equal(unnamed.length,2);
  assert.notEqual(unnamed[0].securitySymbol,unnamed[1].securitySymbol);
  assert.ok(unnamed.every(x=>x.securityIsin===null));
  assert.ok(Math.abs(r.reduce((n,x)=>n+x.weightPct,0)-100)<1e-7);
});

test("invalid issuer feed, dates, unexpected row and negatives fail closed",()=>{
  assert.throws(()=>parseIsharesHoldingsCsv("<html>no data</html>",feed,"SXR8"),/Neplatný/);
  assert.throws(()=>parseIsharesHoldingsCsv(csv.replace("13/Oct/2026","31/Feb/2026"),feed,"SXR8"),/datum/);
  assert.throws(()=>parseIsharesHoldingsCsv(csv+"TICKER,EXTRA\n",feed,"SXR8"),/Neznámý/);
  assert.throws(()=>parseIsharesHoldingsCsv(csv.replace('-0.01','-50.00'),feed,"SXR8"),/významné záporné/);
});

test("the verified public issuer endpoint is read with no Trading 212 credentials",async()=>{
  let called;
  const stub=async(url,init)=>{
    called={url,init};
    return new Response(liveCsv(),{status:200,headers:{"content-type":"text/plain"}});
  };
  const result=await fetchIsharesHoldings(feed,"SXR8",true,stub);
  assert.equal(result.rows.length,11);
  assert.equal(called.url,feed.url);
  assert.equal(called.init.headers.Authorization,undefined);
  assert.equal(result.cached,false);
  const again=await fetchIsharesHoldings(feed,"CSPX",false,async()=>{throw Error("should be cached")});
  assert.equal(again.cached,true);
  assert.equal(again.rows[0].fundSymbol,"CSPX");
  await assert.rejects(fetchIsharesHoldings({...feed,isin:"IE00AAAAAAA0"},"X",true,stub),/Neautorizovaný/);
});

test("complete automatic snapshot wins over single-row newer manual; other funds remain intact",()=>{
  const official=parseIsharesHoldingsCsv(csv,feed,"SXR8");
  const older=[{...official[0],source:"manual-old",asOf:"2026-10-01",weightPct:3}];
  const newer=[{...official[0],source:"manual-new",asOf:"2026-10-14",weightPct:4}];
  const another=[{...official[0],fundIsin:"IE00ZZZZZZZ1",fundSymbol:"OTHER",asOf:"2026-10-10",source:"manual-other"}];
  const first=combineConstituentSources([...older,...another],official);
  assert.equal(first.filter(r=>r.fundIsin===feed.isin).length,official.length);
  assert.equal(first.filter(r=>r.fundSymbol==="OTHER").length,1);
  const second=combineConstituentSources([...newer,...another],official);
  assert.equal(second.filter(r=>r.fundIsin===feed.isin).length,official.length);
  assert.ok(second.filter(r=>r.fundIsin===feed.isin).every(r=>r.source===official[0].source));
  assert.equal(second.filter(r=>r.fundSymbol==="OTHER").length,1);
});

test("route remains local-only and X-Ray triggers automatic refresh",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const route=read("app/api/xray/auto/route.ts");
  assert.ok(route.includes("localOnly(request)"));
  assert.ok(route.includes("getXRayHoldings()"));
  assert.ok(route.includes("fetchIsharesHoldings("));
  const ui=read("components/portfolio-xray.tsx");
  assert.ok(ui.includes("<XRayAutoSync onUpdate={setAutomaticRows}"));
  assert.ok(ui.includes("explainConstituentSources"));
  const sync=read("components/xray-auto-sync.tsx");
  assert.ok(sync.includes('fetch("/api/xray/auto"'));
  assert.ok(sync.includes("refresh(Boolean(refreshSignal?.force),controller.signal)"));
});


test("all expanded iShares feeds are fixed, unique, official issuer URLs",()=>{
  assert.equal(ISHARES_FEEDS.length,10);
  assert.equal(new Set(ISHARES_FEEDS.map(f=>f.isin)).size,10);
  assert.equal(new Set(ISHARES_FEEDS.map(f=>f.productId)).size,10);
  for(const feed of ISHARES_FEEDS){
    assert.equal(new URL(feed.url).hostname,"www.ishares.com");
    assert.ok(feed.url.includes("/products/"+feed.productId+"/"));
    assert.ok(feed.url.endsWith("/latest-holdings.csv"));
    assert.ok(/^IE[0-9A-Z]{10}$/.test(feed.isin));
  }
});

test("extra Type column in real IUS3 feed does not shift asset class or market value",()=>{
  const withType=csv.split("\n").map((line,i)=>{
    if(i===1)return line.replace("Ticker,Name,Sector,","Ticker,Name,Type,Sector,");
    if(i<2||!line.startsWith('"'))return line;
    const secondQuoteEnd=line.indexOf('","',line.indexOf('","')+3);
    if(secondQuoteEnd<0)throw new Error("Invalid synthetic issuer fixture");
    return line.slice(0,secondQuoteEnd+2) + '"'+
      (line.includes('"Cash and/or Derivatives"')?"CASH":"EQUITY")+
      '",' + line.slice(secondQuoteEnd+2);
  }).join("\n");
  const smallcap=ISHARES_FEEDS.find(f=>f.isin==="IE00B2QWCY14");
  assert.ok(smallcap);
  const result=parseIsharesHoldingsCsv(withType,smallcap,"IUS3");
  assert.equal(result.length,11);
  assert.equal(result.find(r=>r.securitySymbol==="MSFT")?.kind,"stock");
  assert.ok(result.find(r=>r.securitySymbol==="MSFT")?.weightPct>39);
  assert.equal(result.find(r=>r.securitySymbol.startsWith("OTHER-"))?.kind,"other");
});

test("different issuer ISINs never share snapshots even if listings use the same symbol",()=>{
  const wsml=ISHARES_FEEDS.find(f=>f.isin==="IE00BF4RFH31");
  const india=ISHARES_FEEDS.find(f=>f.isin==="IE00BZCQB185");
  assert.ok(wsml&&india);
  const a=parseIsharesHoldingsCsv(csv,wsml,"DUP");
  const b=parseIsharesHoldingsCsv(csv,india,"DUP");
  const merged=calculateXRay([
    holder("world","DUP","etf",2872,wsml.isin),
    holder("india","DUP","etf",68,india.isin),
  ],[...a,...b]);
  assert.equal(merged.funds.length,2);
  assert.equal(merged.funds[0].isin,wsml.isin);
  assert.equal(merged.funds[1].isin,india.isin);
  assert.ok(Math.abs(merged.mappedCzk+merged.unallocatedCzk-2940)<1e-6);
  assert.equal(merged.exposures.some(x=>x.directCzk>0),false);
});


test("new SEMI and INRG funds use genuine issuer holdings and preserve unknown residual",()=>{
  const semi=issuerFeedForIsin("IE000I8KRLL9");
  const inrg=issuerFeedForIsin("IE00B1XNHC34");
  assert.ok(semi&&inrg);
  const holdings=[
    holder("semis","SEMI","etf",507,semi.isin),
    holder("energy","INRG","etf",210,inrg.isin),
  ];
  const parsed=[
    ...parseIsharesHoldingsCsv(csv,semi,"SEMI"),
    ...parseIsharesHoldingsCsv(csv,inrg,"INRG"),
  ];
  const result=calculateXRay(holdings,parsed);
  assert.equal(result.denominatorCzk,717);
  assert.equal(result.funds.length,2);
  assert.equal(result.funds.find(f=>f.isin===semi.isin)?.source?.includes("319084"),true);
  assert.equal(result.funds.find(f=>f.isin===inrg.isin)?.source?.includes("251911"),true);
  assert.ok(Math.abs(result.mappedCzk+result.unallocatedCzk-717)<1e-6);
  assert.ok(result.mappedCzk<717);
  assert.ok(result.unallocatedCzk>0);
});

test("failed new issuer request leaves source data untouched and never sends broker key",async()=>{
  const newFund=issuerFeedForIsin("IE000I8KRLL9");
  assert.ok(newFund);
  await assert.rejects(
    fetchIsharesHoldings(newFund,"SEMI",true,async(url,init)=>{
      assert.equal(url,newFund.url);
      assert.equal(init.headers.Authorization,undefined);
      return new Response("<html>blocked</html>",{status:200});
    }),/Neplatný/,
  );
});

// Synthetic source values only. Unlike the low-level market-value fixtures,
// these simulate the independent weights supplied by a live issuer response.
function liveCsv(scale=100, transform=(lines)=>lines) {
  const lines=csv.trimEnd().split("\n");
  const rows=lines.slice(2).map(line=>line.split(",").map(cell=>cell.slice(1,-1)));
  const total=rows.reduce((sum,row)=>sum+Number(row[4]),0);
  for(const row of rows)row[5]=(Number(row[4])/total*scale).toFixed(2);
  return [...lines.slice(0,2),...transform(rows).map(row=>row.map(cell=>'"'+cell+'"').join(","))].join("\n")+"\n";
}

test("live iShares adapter rejects a truncated CSV instead of normalizing it to 100%",async()=>{
  const snapshot=liveCsv(100,rows=>rows.slice(1));
  assert.throws(()=>parseIsharesHoldingsCsv(snapshot,feed,"SXR8",true),/zveřejněné váhy/);
  await assert.rejects(fetchIsharesHoldings(feed,"SXR8",true,async()=>new Response(snapshot)),/zveřejněné váhy/);
});

test("live coverage keeps a reported shortfall and still uses market values for tiny positions",()=>{
  const rows=parseIsharesHoldingsCsv(liveCsv(98.5),feed,"SXR8",true);
  const sum=rows.reduce((s,r)=>s+r.weightPct,0);
  assert.ok(sum>98 && sum<99,"reported shortfall remains uncovered");
  assert.ok(rows.every(r=>r.weightPct>0));
  const result=calculateXRay([holder("etf","SXR8","etf",1000,feed.isin)],rows);
  assert.ok(result.unallocatedCzk>10);
});

test("live weights reject all-zero, excessive, wrong-scale and future snapshots",()=>{
  for(const payload of [
    csv,liveCsv(110),liveCsv(100,rows=>{
      const a=rows[0][5]; rows[0][5]=rows[1][5]; rows[1][5]=a; return rows;
    }),liveCsv().replace("13/Oct/2026","13/Oct/2099"),
  ]) assert.throws(()=>parseIsharesHoldingsCsv(payload,feed,"SXR8",true),/váh|budoucnosti/);
  assert.throws(()=>parseIsharesHoldingsCsv(liveCsv().replace("Weight (%)","Unknown"),feed,"SXR8",true),/zveřejněné váhy/);
});

test("HTTP 400/403 is reported as an unavailable source, never a successful snapshot",async()=>{
  for(const status of [400,403]){
    await assert.rejects(fetchIsharesHoldings(feed,"SXR8",true,async()=>new Response("",{status})),
      new RegExp("HTTP "+status+".*síťového prostředí"));
  }
  await assert.rejects(fetchIsharesHoldings({...feed,productId:"123"},"SXR8",true,async()=>{throw Error("must not fetch");}),/Neautorizovaný/);
});

test("issuer transport bounds streamed response bytes and retains the validated cache",async()=>{
 const target=ISHARES_FEEDS[8];
 const valid=await fetchIsharesHoldings(target,"INRG",true,async()=>new Response(liveCsv()));
 const originalWeight=valid.rows[0].weightPct;
 // Returned objects must not mutate the cached evidence.
 valid.rows[0].weightPct=0;
 let sent=0,cancelled=false;
 const body=new ReadableStream({
   pull(controller){sent++;controller.enqueue(new Uint8Array(1024*1024));if(sent===20)controller.close();},
   cancel(){cancelled=true;}
 });
 await assert.rejects(fetchIsharesHoldings(target,"INRG",true,async()=>new Response(body,{headers:{"content-length":"1"}})),/větší než 8 MB/);
 assert.equal(cancelled,true);
 assert.ok(sent<20);
 const cached=await fetchIsharesHoldings(target,"INRG",false,async()=>{throw Error("cache expected")});
 assert.equal(cached.cached,true);
 assert.equal(cached.fetchedAt,valid.fetchedAt);
 assert.equal(cached.rows[0].weightPct,originalWeight);
});
test("issuer decoder supports split UTF-8 characters and refuses older valid snapshots",async()=>{
 const target=ISHARES_FEEDS[9];
 const payload=liveCsv().replace("MICROSOFT","Syntetická společnost");
 const bytes=new TextEncoder().encode(payload);
 const stream=new ReadableStream({start(controller){for(let i=0;i<bytes.length;i++)controller.enqueue(bytes.subarray(i,i+1));controller.close();}});
 const valid=await fetchIsharesHoldings(target,"CNDX",true,async()=>new Response(stream));
 assert.equal(valid.rows.find(r=>r.securitySymbol==="MSFT").securityName,"Syntetická společnost");
 await assert.rejects(fetchIsharesHoldings(target,"CNDX",true,async()=>new Response(liveCsv().replace("13/Oct/2026","12/Oct/2026"))),/starší datum/);
 const cached=await fetchIsharesHoldings(target,"SXRV",false,async()=>{throw Error("cache expected")});
 assert.equal(cached.rows[0].asOf,"2026-10-13");
 assert.equal(cached.fetchedAt,valid.fetchedAt);
});

test("issuer transport refuses redirects before a second request and cancels rejected bodies",async()=>{
 const target=ISHARES_FEEDS[0];
 for(const location of ["https://example.invalid/holdings.csv",target.url+"?unverified=1"]){
  let requests=0,cancelled=false;
  await assert.rejects(fetchIsharesHoldings(target,"SXR8",true,async(url,init)=>{
   requests++;assert.equal(url,target.url);assert.equal(init.redirect,"manual");
   assert.equal(init.credentials,"omit");assert.equal(init.referrerPolicy,"no-referrer");
   return new Response(new ReadableStream({cancel(){cancelled=true;}}),{status:302,headers:{location}});
  }),/přesměrování nebylo následováno/);
  assert.equal(requests,1);assert.equal(cancelled,true);
 }
});
test("issuer rejects partial HTTP response even with structurally valid CSV",async()=>{
 const target=ISHARES_FEEDS[0];
 await assert.rejects(fetchIsharesHoldings(target,"SXR8",true,async()=>new Response(liveCsv(),{status:206})),/neúplná HTTP odpověď/);
 const redirected=new Response(liveCsv());
 Object.defineProperty(redirected,"redirected",{value:true});
 await assert.rejects(fetchIsharesHoldings(target,"SXR8",true,async()=>redirected),/přesné povolené adrese/);
});

test("iShares diagnostic ignores the newer portfolio snapshot without extending its expiry",async(t)=>{
  const target=ISHARES_FEEDS[0];
  const start=Date.parse("2026-12-11T12:00:00Z");
  let clock=start;
  t.mock.method(Date,"now",()=>clock);
  const dated=(day)=>liveCsv().replace("13/Oct/2026",day+"/Nov/2026");
  const original=await fetchIsharesHoldings(target,"SXR8",true,async()=>new Response(dated(20)));
  clock=start+11*3600_000;
  for(const [day,force] of [[19,false],[21,false],[19,true],[21,true]]){
    let requests=0;
    const observed=await fetchIsharesHoldings(target,"SXR8",force,async()=>{
      requests++;return new Response(dated(day));
    },{cachePolicy:"diagnostic"});
    assert.equal(requests,1);
    assert.equal(observed.cached,false);
    assert.equal(observed.rows[0].asOf,"2026-11-"+day);
    const retained=await fetchIsharesHoldings(target,"SXR8",false,async()=>{throw Error("Expected original cache");});
    assert.deepEqual(retained.rows,original.rows);
    assert.equal(retained.fetchedAt,original.fetchedAt);
  }
  clock=start+12*3600_000+1;
  let requests=0;
  const expired=await fetchIsharesHoldings(target,"SXR8",false,async()=>{
    requests++;return new Response(dated(22));
  });
  assert.equal(requests,1,"diagnostic must not extend the original expiry");
  assert.equal(expired.cached,false);
});
