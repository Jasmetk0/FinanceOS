import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
import * as ishares from "../lib/xray/auto-ishares.ts";
import {probeIssuer} from "../lib/xray/issuer-diagnostics.ts";
import {ISHARES_FEEDS,isharesAlternateSourceUrls,parseIsharesHoldingsWorkbook,fetchIsharesHoldings} from "../lib/xray/auto-ishares.ts";
import {isharesWorkbookCsv} from "../lib/xray/ishares-workbook.ts";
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
 const duplicate=workbookPositions();duplicate[1][0]="S0";
 assert.throws(()=>parse(workbookFixture({positions:duplicate})),/identita/);
});
test("published weights and market value use the original strict completeness checks",()=>{
 for(const scale of [0,90,103]){
  const positions=workbookPositions().map(row=>{row[5]=String(Number(row[5])*scale/100);return row;});
  assert.throws(()=>parse(workbookFixture({positions})),/zveřejněné váhy/);
 }
 const mismatched=workbookPositions();mismatched[0][4]="USD 980.00";
 assert.throws(()=>parse(workbookFixture({positions:mismatched})),/váha nesouhlasí/);
 const negative=workbookPositions();negative[12][4]="USD -20.00";
 assert.throws(()=>parse(workbookFixture({positions:negative})),/významné záporné/);
 for(const [index,value] of [[4,"EUR 98.00"],[4,"USD 9,8.00"],[8,"US"],[3,"Swap"]]){
  const positions=workbookPositions();positions[0][index]=value;
  assert.throws(()=>parse(workbookFixture({positions})),/workbook/);
 }
 const shortfall=workbookPositions().map(row=>{row[5]=String(Number(row[5])*0.985);return row;});
 const coverage=parse(workbookFixture({positions:shortfall})).reduce((sum,row)=>sum+row.weightPct,0);
 assert.ok(Math.abs(coverage-98.5)<1e-7,"shortfall remains uncovered");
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
