import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
import * as ishares from "../lib/xray/auto-ishares.ts";
import {probeIssuer} from "../lib/xray/issuer-diagnostics.ts";
import {ISHARES_FEEDS,isharesAlternateSourceUrls,parseIsharesHoldingsWorkbook,parseIsharesHoldingsCsv,fetchIsharesHoldings} from "../lib/xray/auto-ishares.ts";
import {isharesWorkbookCsv,readIsharesWorkbook} from "../lib/xray/ishares-workbook.ts";
import {parseDelimited} from "../lib/xray/import.ts";
import {calculateXRay} from "../lib/xray/engine.ts";
import {inspectIsharesFeeds} from "../scripts/inspect-ishares-feeds.mjs";
import {workbookIdentity,workbookColumns,workbookFixture,workbookPositions,workbookSheet,workbookRow} from "./fixtures/ishares-workbook.mjs";

const feed=ISHARES_FEEDS[0],url=isharesAlternateSourceUrls(feed)[0];
const parse=xml=>parseIsharesHoldingsWorkbook(xml,feed,"CSPX");
const response=xml=>new Response(xml,{headers:{"content-type":"application/vnd.ms-excel"}});
function fallback(xml,calls=[]){
 return async(source,init)=>{
  calls.push(source);
  assert.equal(init.redirect,"manual");assert.equal(init.credentials,"omit");
  assert.equal(init.cache,"no-store");assert.equal(init.headers.Authorization,undefined);
  assert.equal(init.referrerPolicy,"no-referrer");
  if(source===feed.url)return new Response("Unknown site:uk",{status:400});
  assert.equal(source,url);
  return response(xml);
 };
}
const csv=date=>["Fund Holdings as of,"+date,"Ticker,Name,Asset Class,Market Value,Exchange,Location,Weight (%)",
 ...Array.from({length:10},(_,i)=>"S"+i+",Synthetic "+i+",Equity,100,NYSE,United States,10")].join("\n");

test("official workbook keeps precise values and unknown identities without inventing stock derivatives",()=>{
 const rows=parse(workbookFixture());
 assert.equal(rows.length,12);assert.equal(rows.filter(row=>row.kind==="stock").length,10);
 assert.equal(rows.filter(row=>row.kind==="other").length,2);
 assert.ok(Math.abs(rows.reduce((sum,row)=>sum+row.weightPct,0)-100)<1e-8);
 assert.equal(rows.find(row=>row.securitySymbol==="S0").securityName,"Synthetic & Co");
 assert.ok(rows.every(row=>row.fundIsin===feed.isin&&row.asOf==="2026-12-10"&&row.securityIsin===null&&row.securitySedol===null&&row.issuerLocation===undefined));
 assert.ok(rows.filter(row=>row.kind==="stock").every(row=>row.sector==="Information Technology"));
 assert.ok(rows.every(row=>row.source.startsWith("iShares official holdings (")&&row.source.includes("official workbook")&&row.source.includes("unavailable")));
 const holdings=[{id:"fund",symbol:"CSPX",name:"CSPX",assetClass:"etf",isin:feed.isin,canonicalKey:null,quantity:1,valueCzk:1000,provider:"manual"},
  {id:"direct",symbol:"S0",name:"Synthetic & Co",assetClass:"stock",isin:"US5949181045",canonicalKey:null,quantity:1,valueCzk:200,provider:"manual"}];
 const report=calculateXRay(holdings,rows);
 assert.equal(report.exposures.filter(row=>row.ticker==="S0").length,2);
 assert.ok(Math.abs(report.mappedCzk+report.unallocatedCzk-1200)<1e-7);
 const positions=workbookPositions();
 positions[10][4]="USD 18.00";positions[10][5]="1.80";
 positions[13][4]="USD 1.00";positions[13][5]="0.10";
 const future=parse(workbookFixture({positions})).find(row=>row.securityName==="S&P500 EMINI DEC 26");
 assert.equal(future.kind,"other");assert.equal(future.securityIsin,null);
});
test("only exact verified funds have workbook alternatives",()=>{
 assert.match(url,/^https:\/\/www\.blackrock\.com\/.*portfolioId=253743&/);
 for(const other of ISHARES_FEEDS.filter(f=>!isharesAlternateSourceUrls(f).length)){
  assert.deepEqual(isharesAlternateSourceUrls(other),[]);
  assert.throws(()=>parseIsharesHoldingsWorkbook(workbookFixture(),other,"OTHER"),/Neautorizovaný/);
 }
 assert.deepEqual(isharesAlternateSourceUrls({...feed,productId:"251882"}),[]);
 assert.deepEqual(isharesAlternateSourceUrls({...feed,url:feed.url+"?extra=1"}),[]);
 assert.throws(()=>parse(workbookFixture({identity:{...workbookIdentity,isin:ISHARES_FEEDS[1].isin}})),/identita/);
 for(const key of ["fundName","benchmark","currency","income"])
  assert.throws(()=>parse(workbookFixture({identity:{...workbookIdentity,[key]:"Different"}})),/identita/);
});
test("the observed bare marketing ampersands are narrowly bounded; source names remain escaped XML",()=>{
 const extraSheets=workbookSheet("Growth of Hypothetical 10,000",[["",workbookIdentity.fundName,workbookIdentity.benchmark]]);
 assert.deepEqual(parse(workbookFixture({literalMarketing:true,extraSheets})),parse(workbookFixture()));
 for(const type of ["Number","DateTime"])
  assert.throws(()=>parse(workbookFixture({literalMarketing:true}).replace('ss:Type="String">iShares Core S&P','ss:Type="'+type+'">iShares Core S&P')),/entita/);
 assert.throws(()=>parse(workbookFixture().replace("Synthetic &amp; Co","Synthetic & Co")),/entita/);
 assert.throws(()=>parse(workbookFixture().replace("Synthetic &amp; Co","&unknown;")),/entita/);
 assert.throws(()=>parse(workbookFixture().replace("Synthetic &amp; Co","&#0;")),/XML znak/);
 const escaped=parse(workbookFixture().replace("Synthetic &amp; Co","Synthetic &#38; Co"));
 assert.equal(escaped[0].securityName,"Synthetic & Co");
});
test("workbook identity, full table, calendar and independent equity count cannot be truncated or guessed",()=>{
 for(const xml of [
  workbookFixture({count:9}),workbookFixture({countDate:"09/Dec/2026"}),
  workbookFixture({columns:workbookColumns.map(c=>c==="Weight (%)"?"Market Value":c)}),
  workbookFixture({footer:false}),workbookFixture({positions:workbookPositions().slice(1)}),
  workbookFixture().replace(workbookRow(["All"]),workbookRow(["Top holdings"])),
  workbookFixture({extraSheets:workbookSheet("Holdings",[])}),
  workbookFixture().replace("</ss:Workbook>",""),
  workbookFixture().replace(workbookRow(["ISIN",feed.isin]),workbookRow(["ISIN",feed.isin])+workbookRow(["ISIN",feed.isin])),
 ])assert.throws(()=>parse(xml),/workbook/);
 assert.throws(()=>parse(workbookFixture({date:"31/Feb/2026"})),/datum/);
 assert.throws(()=>parse(workbookFixture({date:"10/Dec/2099"})),/budoucnosti/);
 const missing=workbookPositions();missing[1][0]="";
 assert.throws(()=>parse(workbookFixture({positions:missing})),/workbook/);
});
test("published weights and market value use the original strict completeness checks",()=>{
 for(const scale of [0,90,103]){
  const positions=workbookPositions().map(row=>{row[5]=String(Number(row[5])*scale/100);return row;});
  assert.throws(()=>parse(workbookFixture({positions})),/zveřejněné váhy/);
 }
 const mismatched=workbookPositions();mismatched[0][4]="USD 196.00";mismatched[1][4]="USD 0.00";
 assert.throws(()=>parse(workbookFixture({positions:mismatched})),/váha nesouhlasí/);
 const negative=workbookPositions();negative[12][4]="USD -20.00";
 assert.throws(()=>parse(workbookFixture({positions:negative})),/významné záporné/);
 for(const [index,value] of [[4,"EUR 98.00"],[4,"USD 9,8.00"],[8,"US"],[3,"Swap"]]){
  const positions=workbookPositions();positions[0][index]=value;
  assert.throws(()=>parse(workbookFixture({positions})),/workbook/);
 }
 const shortfall=workbookPositions().map(row=>{row[5]=String(Number(row[5])*0.985);return row;});
 const shortfallXml=workbookFixture({positions:shortfall});
 assert.throws(()=>parse(shortfallXml),/váha nesouhlasí/,"scaled weights are not valid rounding against independent NAV");
 const legacy=parseIsharesHoldingsCsv(isharesWorkbookCsv(shortfallXml,workbookIdentity),feed,"CSPX",true);
 assert.ok(Math.abs(legacy.reduce((sum,row)=>sum+row.weightPct,0)-98.5)<1e-7,"CSV without workbook evidence keeps its established policy");
});
test("bounded SpreadsheetML parser rejects unsafe syntax, namespace changes and conflicting cell indices",()=>{
 for(const replace of [
  xml=>'<!DOCTYPE ss:Workbook [<!ENTITY x SYSTEM "file:///private">]>'+xml,
  xml=>xml.replace("<ss:Table>","<ss:Table xmlns:ss=\"urn:other\">"),
  xml=>xml.replace("<ss:Cell>","<ss:Cell ss:Formula=\"=HYPERLINK(&quot;https://invalid&quot;)\">"),
  xml=>xml.replace("<ss:Cell>","<ss:Cell ss:Index=\"1\" ss:Index=\"1\">"),
  xml=>xml.replace("<ss:Cell>","<ss:Cell ss:Index=\"999999999\">"),
  xml=>xml.replace("</ss:Data>","<ss:Data ss:Type=\"String\">nested</ss:Data></ss:Data>"),
  xml=>xml.replace("</ss:Cell>",'<ss:Data ss:Type="String">duplicate</ss:Data></ss:Cell>'),
  xml=>xml.replace("</ss:Workbook>","</ss:Workbook><ss:Workbook/>"),
  xml=>xml.replace("Synthetic &amp; Co","x".repeat(16_385)),
 ])assert.throws(()=>parse(replace(workbookFixture())),/workbook/);
 assert.throws(()=>isharesWorkbookCsv("x".repeat(8*1024*1024+1),workbookIdentity),/8 MB/);
 const indexed=workbookFixture().replaceAll("<ss:Row><ss:Cell>","<ss:Row><ss:Cell ss:Index=\"1\">");
 assert.deepEqual(parse(indexed),parse(workbookFixture()));
 const footer=workbookRow(["Detailed Holdings and Analytics contains detailed portfolio holdings information and select analytics."]);
 assert.deepEqual(parse(workbookFixture().replace(footer,footer.replace("<ss:Cell>","<ss:Cell ss:MergeAcross=\"8\">"))),parse(workbookFixture()));
});
test("HTTP 400 fallback returns truthful workbook provenance through production cache and diagnostics",async()=>{
 const calls=[],xml=workbookFixture();
 const result=await fetchIsharesHoldings(feed,"CSPX",true,fallback(xml,calls));
 assert.deepEqual(calls,[feed.url,url]);assert.equal(result.sourceUrl,url);assert.equal(result.cached,false);
 const cached=await fetchIsharesHoldings(feed,"SXR8",false,async()=>{throw Error("cache expected")});
 assert.equal(cached.sourceUrl,url);assert.equal(cached.cached,true);
 assert.equal(cached.fetchedAt,result.fetchedAt);assert.equal(cached.rows[0].fundSymbol,"SXR8");
 for(const date of ["09/Dec/2026","11/Dec/2026"]){
  const read=await fetchIsharesHoldings(feed,"CSPX",false,fallback(workbookFixture({date})),{cachePolicy:"diagnostic"});
  assert.equal(read.sourceUrl,url);assert.equal(read.cached,false);
  const retained=await fetchIsharesHoldings(feed,"CSPX",false,async()=>{throw Error("cache expected")});
  assert.deepEqual(retained.rows,result.rows);assert.equal(retained.fetchedAt,result.fetchedAt);
 }
 await assert.rejects(fetchIsharesHoldings(feed,"CSPX",true,fallback(workbookFixture({date:"09/Dec/2026"}))),/starší datum/);
 const report=await inspectIsharesFeeds({feeds:[feed],now:()=>new Date("2026-12-11T12:00:00Z"),fetchImpl:fallback(xml)});
 assert.equal(report.results[0].status,"validated");assert.equal(report.results[0].sourceUrl,url);
 assert.equal(report.results[0].rows,12);assert.equal(report.results[0].weightPct,100);
});
test("unverified responses do not trigger fallbacks or replace a validated production snapshot",async()=>{
 const original=await fetchIsharesHoldings(feed,"CSPX",true,fallback(workbookFixture()));
 for(const create of [
  ()=>new Response("",{status:302,headers:{location:url}}),
  ()=>new Response("",{status:403}),
  ()=>new Response(csv("10/Dec/2026"),{status:206}),
  ()=>new Response("<html>wrong format</html>"),
 ]){
  let requests=0;
  await assert.rejects(fetchIsharesHoldings(feed,"CSPX",true,async()=>{requests++;return create();}));
  assert.equal(requests,1);
 }
 for(const make of [
  ()=>new Response(workbookFixture(),{headers:{"content-type":"text/html"}}),
  ()=>response(workbookFixture({count:9})),
  ()=>{const r=response(workbookFixture());Object.defineProperty(r,"url",{value:url+"&unapproved=1"});return r;},
  ()=>{const r=response(workbookFixture());Object.defineProperty(r,"redirected",{value:true});return r;},
  ()=>new Response("",{status:302,headers:{location:feed.url}}),
  ()=>new Response(new Uint8Array([0xff,0xff]),{headers:{"content-type":"application/vnd.ms-excel"}}),
 ]){
  let requests=0;
  await assert.rejects(fetchIsharesHoldings(feed,"CSPX",true,async source=>{
   requests++;return source===feed.url?new Response("",{status:400}):make();
  }));
  assert.equal(requests,2);
 }
 let cancelled=false,sent=0;
 const large=new ReadableStream({pull(controller){sent++;controller.enqueue(new Uint8Array(1024*1024));if(sent===20)controller.close();},cancel(){cancelled=true;}});
 await assert.rejects(fetchIsharesHoldings(feed,"CSPX",true,async source=>source===feed.url?new Response("",{status:400}):
  new Response(large,{headers:{"content-type":"application/vnd.ms-excel","content-length":"1"}})),/8 MB/);
 assert.equal(cancelled,true);assert.ok(sent<20);
 const retained=await fetchIsharesHoldings(feed,"CSPX",false,async()=>{throw Error("cache expected")});
 assert.deepEqual(retained.rows,original.rows);assert.equal(retained.sourceUrl,url);
 for(const other of ISHARES_FEEDS.filter(f=>!isharesAlternateSourceUrls(f).length)){
  let requests=0;
  await assert.rejects(fetchIsharesHoldings(other,"OTHER",true,async()=>{requests++;return new Response("",{status:400});}),/HTTP 400/);
  assert.equal(requests,1);
 }
});

test("actual global live canary forwards the explicit workbook alternative and reports its actual URL",async()=>{
 const source=readFileSync(new URL("../scripts/check-live-issuer-feeds.mjs",import.meta.url),"utf8");
 const output=[],errors=[],files=[];
 const now=Date.parse("2026-12-11T12:00:00Z");
 const regular=(isin,symbol,sourceUrl)=>({
  rows:Array.from({length:10},(_,i)=>({fundIsin:isin,fundSymbol:symbol,
   securitySymbol:"S"+i,securityName:"Synthetic "+i,securityIsin:null,
   weightPct:10,kind:"stock",asOf:"2026-12-10",source:"Synthetic source"})),
  fetchedAt:new Date(now).toISOString(),sourceUrl,
 });
 const spyi="IE00B3YLTY66",vwce="IE00BK5BQT80",vall="IE0009HF1MK9";
 const modules={
  "node:fs/promises":{appendFile:async()=>assert.fail("Unexpected summary write"),
   writeFile:async(path,body)=>files.push({path,body})},
  "../lib/xray/issuer-diagnostics.ts":{probeIssuer:(target,read)=>probeIssuer(target,read,()=>now)},
  "../lib/xray/auto-ishares.ts":{...ishares,ISHARES_FEEDS:[feed],
   fetchIsharesHoldings:async(f,symbol)=>({
    rows:parseIsharesHoldingsWorkbook(workbookFixture(),f,symbol),
    fetchedAt:new Date(now).toISOString(),sourceUrl:url,
   })},
  "../lib/xray/auto-spyi.ts":{SPYI_ISIN:spyi,SPYI_OFFICIAL_URL:"https://issuer.test/spyi",
   fetchSpyiHoldings:async symbol=>regular(spyi,symbol,"https://issuer.test/spyi")},
  "../lib/xray/auto-vanguard.ts":{VWCE_ISIN:vwce,VALL_ISIN:vall,VANGUARD_EU_GRAPHQL_URL:"https://issuer.test/vanguard",
   fetchVwceHoldings:async symbol=>regular(vwce,symbol,"https://issuer.test/vanguard"),
   fetchVallHoldings:async symbol=>regular(vall,symbol,"https://issuer.test/vanguard")},
  "../lib/xray/auto-invesco.ts":{INVESCO_ARCHIVE_FEEDS:[],fetchInvescoArchiveHoldings:()=>assert.fail("No fixture archives")},
 };
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
 const processStub={argv:[],env:{XRAY_CANARY_REPORT_PATH:"fixture-report"}};
 await new AsyncFunction("require","exports","process","console",compiled)(name=>{
  assert.ok(Object.hasOwn(modules,name),"Unexpected import "+name);return modules[name];
 },{},processStub,{log:text=>output.push(text),error:text=>errors.push(text)});
 assert.deepEqual(errors,[]);
 assert.equal(output.length,1);assert.equal(files.length,1);
 assert.equal(files[0].body,output[0]);assert.equal(processStub.exitCode,undefined);
 const report=JSON.parse(output[0]),cspx=report.findings[0];
 assert.equal(cspx.status,"healthy");assert.equal(cspx.source,url);
 assert.equal(cspx.rows,12);assert.equal(cspx.asOf,"2026-12-10");
});

test("separately verified India workbook has its own immutable identity and source",async()=>{
 const india=ISHARES_FEEDS.find(f=>f.isin==="IE00BZCQB185");
 const sourceUrl=isharesAlternateSourceUrls(india)[0];
 assert.ok(sourceUrl.includes("portfolioId=297617&"));assert.notEqual(sourceUrl,url);
 const identity={isin:india.isin,fundName:"iShares MSCI India UCITS ETF",
  benchmark:"MSCI India Index (Net)",currency:"USD",income:"Accumulating"};
 const xml=workbookFixture({identity});
 const rows=parseIsharesHoldingsWorkbook(xml,india,"NDIA");
 assert.ok(rows.every(row=>row.fundIsin===india.isin&&row.fundSymbol==="NDIA"));
 assert.throws(()=>parse(xml),/identita/);
 assert.throws(()=>parseIsharesHoldingsWorkbook(workbookFixture(),india,"NDIA"),/identita/);
 const calls=[];
 const result=await fetchIsharesHoldings(india,"NDIA",true,async source=>{
  calls.push(source);
  if(source===india.url)return new Response("",{status:400});
  assert.equal(source,sourceUrl);return response(xml);
 });
 assert.deepEqual(calls,[india.url,sourceUrl]);assert.equal(result.sourceUrl,sourceUrl);
 assert.deepEqual(result.rows,rows);
 const cached=await fetchIsharesHoldings(india,"QDV5",false,async()=>assert.fail("cache expected"));
 assert.equal(cached.sourceUrl,sourceUrl);assert.equal(cached.rows[0].fundIsin,india.isin);
 assert.equal(cached.rows[0].fundSymbol,"QDV5");
});

test("ambiguous workbook tickers stay separate even for identical names/currencies and generated-symbol collisions",()=>{
 const positions=workbookPositions();
 positions[0][0]="DUP";positions[1][0]="DUP";
 positions[0][1]="Same issuer";positions[1][1]="Same issuer";
 positions[0][4]="USD 147.00";positions[0][5]="14.70";
 positions[1][4]="USD 49.00";positions[1][5]="4.90";
 positions[2][0]="DUP@WORKBOOK#ROW4"; // A later real source ticker reserves this exact string.
 positions[3][0]="-";positions[4][0]="-";
 const xml=workbookFixture({positions}),rows=parse(xml),stocks=rows.filter(row=>row.kind==="stock");
 assert.equal(stocks.length,10);assert.equal(new Set(stocks.map(row=>row.securitySymbol)).size,10);
 assert.equal(stocks[0].securitySymbol,"DUP@WORKBOOK-1#ROW4");
 assert.equal(stocks[1].securitySymbol,"DUP@WORKBOOK#ROW5");
 assert.ok(Math.abs(stocks[0].weightPct-14.7)<1e-10);
 assert.ok(Math.abs(stocks[1].weightPct-4.9)<1e-10);
 assert.equal(stocks[2].securitySymbol,"DUP@WORKBOOK#ROW4");
 assert.equal(stocks[3].securitySymbol,"-@WORKBOOK#ROW7");
 assert.equal(stocks[4].securitySymbol,"-@WORKBOOK#ROW8");
 assert.equal(stocks[5].securitySymbol,"S5");
 assert.ok(stocks.every(row=>!row.securityIsin&&!row.securitySedol));
 assert.deepEqual(rows,parse(xml),"row identity is deterministic within this source snapshot");
 const holding=(id,isin)=>({id,symbol:id,name:id,assetClass:"etf",isin,canonicalKey:null,quantity:1,valueCzk:1000,provider:"manual"});
 const india=ISHARES_FEEDS.find(f=>f.isin==="IE00BZCQB185");
 const report=calculateXRay([holding("CSPX",feed.isin),holding("NDIA",india.isin),
  {id:"direct",symbol:"DUP@WORKBOOK-1#ROW4",name:"Same issuer",assetClass:"stock",isin:"US5949181045",canonicalKey:null,quantity:1,valueCzk:200,provider:"manual"}],[
  ...rows,...rows.map(row=>({...row,fundSymbol:"NDIA",fundIsin:india.isin})),
 ]);
 assert.equal(report.exposures.filter(row=>row.ticker.startsWith("DUP@WORKBOOK")).length,7);
 assert.ok(Math.abs(report.mappedCzk+report.unallocatedCzk-2200)<1e-7);
});
test("observed Fund Base Currency and Type-header variants remain explicit, with no alias guessing",()=>{
 const identity={...workbookIdentity,baseCurrencyLabel:"Fund Base Currency",includeTypeColumn:true};
 const types={Equity:"EQUITY",Cash:"CASH","Cash Collateral and Margins":"CASH",FX:"FX",Futures:"FUTURE"};
 const positions=workbookPositions().map(row=>[...row.slice(0,2),types[row[3]],...row.slice(2)]);
 const columns=[...workbookColumns.slice(0,2),"Type",...workbookColumns.slice(2)];
 const xml=workbookFixture({identity,positions,columns});
 const csv=isharesWorkbookCsv(xml,identity);
 const result=parseIsharesHoldingsCsv(csv,feed,"CSPX",true);
 assert.deepEqual(result.map(row=>({...row,source:null})),parse(workbookFixture()).map(row=>({...row,source:null})));
 assert.throws(()=>isharesWorkbookCsv(xml,{...identity,baseCurrencyLabel:"Base Currency"}),/Base Currency/);
 assert.throws(()=>isharesWorkbookCsv(xml,{...identity,includeTypeColumn:false}),/tabulka/);
 const double=xml.replace(workbookRow(["Fund Base Currency","USD"]),workbookRow(["Fund Base Currency","USD"])+workbookRow(["Base Currency","USD"]));
 assert.throws(()=>isharesWorkbookCsv(double,identity),/duplicitní/);
 const duplicateHeader=columns.map(c=>c==="Name"?"Type":c);
 assert.throws(()=>isharesWorkbookCsv(workbookFixture({identity,positions,columns:duplicateHeader}),identity),/tabulka/);
 const noType=isharesWorkbookCsv(workbookFixture(),workbookIdentity);
 assert.ok(!noType.split("\n")[1].includes('"Type"'),"never manufacture Type for nine-column sources");
 assert.equal(parseIsharesHoldingsCsv(noType,feed,"CSPX",true).filter(r=>r.kind==="stock").length,10);
 const moneyMarket=workbookPositions();moneyMarket[11][3]="Money Market";
 assert.equal(parse(workbookFixture({positions:moneyMarket})).find(r=>r.securityName==="CASH COLLATERAL").kind,"other");
});
test("explicit derivative/unknown Type preserves value as other in CSV and workbook without changing raw Equity count",()=>{
 for(const type of ["TRS","CFD","","UNKNOWN"]){
  const csv=["Fund Holdings as of,10/Dec/2026","Ticker,Name,Type,Asset Class,Market Value,Weight (%),Exchange,Location",
   ...Array.from({length:10},(_,i)=>"S"+i+",Synthetic "+i+","+(i===0?type:"EQUITY")+",Equity,100,10,,")].join("\n");
  const rows=parseIsharesHoldingsCsv(csv,feed,"CSPX",true);
  assert.equal(rows.filter(r=>r.kind==="stock").length,9);
  const derivative=rows.find(r=>r.securityName==="Synthetic 0");
  assert.equal(derivative.kind,"other");assert.equal(derivative.weightPct,10);
  assert.equal(derivative.securityIsin,null);assert.equal(derivative.securitySedol,null);
  const report=calculateXRay([{id:"fund",symbol:"CSPX",name:"CSPX",assetClass:"etf",isin:feed.isin,canonicalKey:null,quantity:1,valueCzk:1000,provider:"manual"}],rows);
  assert.equal(report.mappedCzk,900);assert.equal(report.unallocatedCzk,100);
  const identity={...workbookIdentity,includeTypeColumn:true};
  const positions=workbookPositions().map(row=>[...row.slice(0,2),row[3]==="Equity"?"EQUITY":"CASH",...row.slice(2)]);
  positions[0][2]=type;
  const columns=[...workbookColumns.slice(0,2),"Type",...workbookColumns.slice(2)];
  const normalized=isharesWorkbookCsv(workbookFixture({identity,positions,columns,count:10}),identity);
  const workbookRows=parseIsharesHoldingsCsv(normalized,feed,"CSPX",true);
  assert.equal(workbookRows.filter(r=>r.kind==="stock").length,9);
  assert.equal(workbookRows.find(r=>r.securityName==="Synthetic & Co").kind,"other");
  assert.ok(Math.abs(workbookRows.reduce((n,r)=>n+r.weightPct,0)-100)<1e-7);
 }
 const duplicate="Fund Holdings as of,10/Dec/2026\nTicker,Name,Type,Type,Asset Class,Market Value,Weight (%),Exchange,Location\n"+
  Array.from({length:10},(_,i)=>"S"+i+",Synthetic,EQUITY,TRS,Equity,100,10,,").join("\n");
 assert.throws(()=>parseIsharesHoldingsCsv(duplicate,feed,"CSPX",true),/duplicitní sloupec Type/);
});

test("source row numbers and numeric evidence survive zero-value rows before ambiguous equities",()=>{
 const positions=workbookPositions();positions.unshift(positions.pop());
 positions[1][0]="DUP";positions[2][0]="DUP";positions[2][1]=positions[1][1];
 const xml=workbookFixture({positions}),csv=isharesWorkbookCsv(xml,workbookIdentity);
 const normalized=parseDelimited(csv,",").slice(2);
 assert.equal(normalized.length,positions.length);
 for(let i=0;i<positions.length;i++){
  assert.equal(Number(normalized[i][4]),Number(positions[i][4].slice(4)));
  assert.equal(Number(normalized[i][5]),Number(positions[i][5]));
 }
 assert.equal(normalized[1][0],"DUP@WORKBOOK#ROW5");
 assert.equal(normalized[2][0],"DUP@WORKBOOK#ROW6");
 const result=parse(xml);
 assert.equal(result.length,positions.filter(row=>Number(row[4].slice(4))>0).length);
 assert.equal(result.filter(row=>row.kind==="stock").length,10);
 assert.ok(result.some(row=>row.securitySymbol==="DUP@WORKBOOK#ROW5"));
 assert.ok(result.some(row=>row.securitySymbol==="DUP@WORKBOOK#ROW6"));
 const base=csv.replace('"Market Value"','"Market Value"," market value "');
 const duplicated=base.split("\n").map((row,i)=>i<2?row:row+",0").join("\n");
 assert.throws(()=>parseIsharesHoldingsCsv(duplicated,feed,"CSPX",true),/duplicitní sloupec market value/);
});

test("only the seven individually verified workbook contracts are enabled and preserve per-fund provenance",async()=>{
 const expected=[
  {isin:"IE00B5BMR087",fundName:"iShares Core S&P 500 UCITS ETF",benchmark:"S&P 500 Index"},
  {isin:"IE00B4L5Y983",fundName:"iShares Core MSCI World UCITS ETF",benchmark:"MSCI World Index (Net)",baseCurrencyLabel:"Fund Base Currency"},
  {isin:"IE00B6R52259",fundName:"iShares MSCI All Country World UCITS ETF",benchmark:"MSCI All Country World Index (Net)"},
  {isin:"IE00BKM4GZ66",fundName:"iShares Core MSCI EM IMI UCITS ETF",benchmark:"MSCI Emerging Markets Investable Market Index (USD) (Net)"},
  {isin:"IE00BF4RFH31",fundName:"iShares MSCI World Small Cap UCITS ETF",benchmark:"MSCI World Small Cap Index (Net)"},
  {isin:"IE00BZCQB185",fundName:"iShares MSCI India UCITS ETF",benchmark:"MSCI India Index (Net)"},
  {isin:"IE00B53SZB19",fundName:"iShares NASDAQ 100 UCITS ETF",benchmark:"NASDAQ 100 Index",baseCurrencyLabel:"Fund Base Currency",includeTypeColumn:true},
 ];
 assert.deepEqual(ISHARES_FEEDS.filter(f=>isharesAlternateSourceUrls(f).length).map(f=>f.isin),expected.map(x=>x.isin));
 for(const profile of expected){
  const identity={...profile,currency:"USD",income:"Accumulating"};
  const target=ISHARES_FEEDS.find(f=>f.isin===identity.isin);
  const alternative=isharesAlternateSourceUrls(target);
  assert.equal(alternative.length,1);assert.equal(new URL(alternative[0]).searchParams.get("portfolioId"),target.productId);
  const source=workbookPositions();
  const typeOf={Equity:"EQUITY",Cash:"CASH","Cash Collateral and Margins":"CASH",FX:"FX",Futures:"FUTURE"};
  const positions=identity.includeTypeColumn?source.map(r=>[...r.slice(0,2),typeOf[r[3]],...r.slice(2)]):source;
  const columns=identity.includeTypeColumn?[...workbookColumns.slice(0,2),"Type",...workbookColumns.slice(2)]:workbookColumns;
  const xml=workbookFixture({identity,positions,columns}),calls=[];
  const result=await fetchIsharesHoldings(target,"OWNED",true,async address=>{
   calls.push(address);
   if(address===target.url)return new Response("",{status:400});
   assert.equal(address,alternative[0]);return response(xml);
  });
  assert.deepEqual(calls,[target.url,alternative[0]]);
  assert.equal(result.sourceUrl,alternative[0]);
  assert.ok(result.rows.every(r=>r.fundIsin===target.isin&&r.fundSymbol==="OWNED"));
  assert.equal(result.rows.filter(r=>r.kind==="stock").length,10);
  const cached=await fetchIsharesHoldings(target,"SECOND-LISTING",false,async()=>assert.fail("cache expected"));
  assert.equal(cached.sourceUrl,alternative[0]);assert.equal(cached.rows[0].fundSymbol,"SECOND-LISTING");
 }
 // IUS3/INRG disclose unidentifiable CFD lines; IUS3/SEMI also exceed
 // the unchanged negative-exposure bound.
 for(const isin of ["IE00B2QWCY14","IE000I8KRLL9","IE00B1XNHC34"]){
  const target=ISHARES_FEEDS.find(f=>f.isin===isin);assert.deepEqual(isharesAlternateSourceUrls(target),[]);
  assert.throws(()=>parseIsharesHoldingsWorkbook(workbookFixture(),target,"REJECTED"),/Neautorizovaný/);
 }
});

test("independent whole-fund assets validate rounded long-tail weights while preserving the published shortfall",()=>{
 const positions=[
  ...Array.from({length:10},(_,i)=>["BIG"+i,"Large source "+i,"Information Technology","Equity","USD 865.30","8.65","865.30","1.00","USD"]),
  ...Array.from({length:300},(_,i)=>["SMALL"+i,"Small source "+i,"Industrials","Equity","USD 4.49","0.04","4.49","1.00","USD"]),
 ];
 const xml=workbookFixture({positions,count:310,fundNav:"10,000"});
 const {csv,valuation}=readIsharesWorkbook(xml,workbookIdentity);
 assert.equal(valuation.netAssetsOfFund,10000);
 assert.equal(valuation.currency,"USD");assert.equal(valuation.asOf,"10/Dec/2026");
 assert.throws(()=>parseIsharesHoldingsCsv(csv,feed,"CSPX",true),/váha nesouhlasí/,"legacy rounded-sum expectation rejects this documented rounding pattern");
 const rows=parse(xml);
 assert.equal(rows.length,310);assert.ok(rows.every(row=>row.kind==="stock"));
 assert.ok(Math.abs(rows.reduce((n,r)=>n+r.weightPct,0)-98.5)<1e-7);
 assert.ok(Math.abs(rows[0].weightPct-8.523205)<1e-7,"output still conservatively preserves published 98.5% coverage");
 const report=calculateXRay([{id:"fund",symbol:"CSPX",name:"CSPX",assetClass:"etf",isin:feed.isin,canonicalKey:null,quantity:1,valueCzk:10000,provider:"manual"}],rows);
 assert.ok(Math.abs(report.mappedCzk-9850)<1e-6);
 assert.ok(Math.abs(report.unallocatedCzk-150)<1e-6);
});
test("workbook assets require the unique exact whole-fund field, matching currency/date and positive finite value",()=>{
 const valid=workbookFixture();
 const nav=workbookRow(["Net Assets of Fund","USD 1000.00","as of 10/Dec/2026"]);
 for(const xml of [
  workbookFixture({omitFundNav:true}),
  valid.replace(nav,workbookRow(["Net Assets","USD 1000.00","as of 10/Dec/2026"])),
  valid.replace(nav,workbookRow(["Net Assets of Share Class","USD 1000.00","as of 10/Dec/2026"])),
  valid.replace(nav,workbookRow(["NAV","USD 1000.00","as of 10/Dec/2026"])),
  valid.replace(nav,nav+nav),
  valid.replace(nav,nav+workbookRow([" net assets of fund ","USD 1000.00","as of 10/Dec/2026"])),
  workbookFixture({fundNavCurrency:"EUR"}),
  workbookFixture({fundNavDate:"09/Dec/2026"}),
  workbookFixture({fundNavDate:"31/Feb/2026"}),
  workbookFixture({fundNav:"0"}),workbookFixture({fundNav:"-1000"}),
  workbookFixture({fundNav:"NaN"}),workbookFixture({fundNav:"Infinity"}),
 ])assert.throws(()=>parse(xml),/workbook/);
 assert.throws(()=>parse(workbookFixture({date:"31/Feb/2026",fundNavDate:"31/Feb/2026"})),/datum/);
 assert.throws(()=>parse(workbookFixture({fundNav:"2000"})),/Net Assets of Fund do 0,1/);
 assert.throws(()=>parse(workbookFixture({fundNav:"0."+"0".repeat(307)+"1"})),/Net Assets of Fund do 0,1/,"nonfinite NAV deviation is rejected");
});
test("whole-fund reconciliation uses signed values and never relaxes existing exposure or row checks",()=>{
 const positions=workbookPositions();
 positions[10][4]="USD 20.0005";positions[10][5]="2.00";
 positions[12][4]="USD -1.0005";positions[12][5]="-0.10";
 // Positive-only deviation exceeds 0.1%, but signed net is exactly NAV;
 // the negative/positive ratio itself remains below the existing 0.1% cap.
 const xml=workbookFixture({positions});
 const rows=parse(xml);
 assert.ok(rows.every(row=>Number.isFinite(row.weightPct)));
 assert.ok(Math.abs(rows.reduce((n,r)=>n+r.weightPct,0)-100)<1e-7);
 const tooNegative=workbookPositions();tooNegative[12][4]="USD -20.00";
 assert.throws(()=>parse(workbookFixture({positions:tooNegative,fundNav:"980"})),/významné záporné/);
 const wrongWeights=workbookPositions();wrongWeights[0][5]="0";wrongWeights[1][5]="19.60";
 assert.throws(()=>parse(workbookFixture({positions:wrongWeights})),/váha nesouhlasí/);
 const {csv,valuation}=readIsharesWorkbook(workbookFixture(),workbookIdentity);
 for(const changed of [
  {...valuation,fundIsin:"IE00B4L5Y983"},{...valuation,asOf:"09/Dec/2026"},
  {...valuation,currency:"EUR"},{...valuation,netAssetsOfFund:Infinity},
  {...valuation,netAssetsOfFund:0},
 ])assert.throws(()=>parseIsharesHoldingsCsv(csv,feed,"CSPX",true,changed),/evidence/);
 assert.throws(()=>parseIsharesHoldingsCsv(csv,feed,"CSPX",false,valuation),/evidence/);
});
test("finite individual values cannot bypass aggregate or NAV guards by overflowing their sum",()=>{
 const big="1"+"0".repeat(308);
 assert.equal(Number.isFinite(Number(big)),true);
 const positions=Array.from({length:1000},(_,i)=>["HUGE"+i,"Large finite source "+i,"Industrials","Equity","USD "+big,"0.10",big,"1.00","USD"]);
 const xml=workbookFixture({positions,count:1000,fundNav:big});
 assert.throws(()=>parse(xml),/Součet tržních hodnot.*konečný rozsah/);
 const {csv}=readIsharesWorkbook(xml,workbookIdentity);
 assert.throws(()=>parseIsharesHoldingsCsv(csv,feed,"CSPX",true),/Součet tržních hodnot.*konečný rozsah/);
});
