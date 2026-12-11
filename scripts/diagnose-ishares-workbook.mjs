import assert from "node:assert/strict";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {createHash} from "node:crypto";
import {ISHARES_FEEDS,isharesAlternateSourceUrls,parseIsharesHoldingsCsv,fetchIsharesHoldings} from "../lib/xray/auto-ishares.ts";
import {readIsharesWorkbook} from "../lib/xray/ishares-workbook.ts";
import {parseDelimited} from "../lib/xray/import.ts";
const contracts=[{"isin":"IE00B5BMR087","productId":"253743","expectedEquityCount":504,"expectedSourceRows":511,"identity":{"isin":"IE00B5BMR087","fundName":"iShares Core S&P 500 UCITS ETF","benchmark":"S&P 500 Index","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Base Currency","includeTypeColumn":false},"reportedWeight":100.06,"positiveValue":149327210694.78,"negativeValue":56.35},{"isin":"IE00B4L5Y983","productId":"251882","expectedEquityCount":1214,"expectedSourceRows":1247,"identity":{"isin":"IE00B4L5Y983","fundName":"iShares Core MSCI World UCITS ETF","benchmark":"MSCI World Index (Net)","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Fund Base Currency","includeTypeColumn":false},"reportedWeight":100.18,"positiveValue":140377505874.08,"negativeValue":283.15},{"isin":"IE00B6R52259","productId":"251850","expectedEquityCount":1609,"expectedSourceRows":1664,"identity":{"isin":"IE00B6R52259","fundName":"iShares MSCI All Country World UCITS ETF","benchmark":"MSCI All Country World Index (Net)","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Base Currency","includeTypeColumn":false},"reportedWeight":99.85,"positiveValue":35160332318.36,"negativeValue":995.9699999999999},{"isin":"IE00BKM4GZ66","productId":"264659","expectedEquityCount":2814,"expectedSourceRows":2851,"identity":{"isin":"IE00BKM4GZ66","fundName":"iShares Core MSCI EM IMI UCITS ETF","benchmark":"MSCI Emerging Markets Investable Market Index (USD) (Net)","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Base Currency","includeTypeColumn":false},"reportedWeight":98.35000000000001,"positiveValue":41440771119.32,"negativeValue":0.19},{"isin":"IE00BF4RFH31","productId":"296576","expectedEquityCount":3565,"expectedSourceRows":3586,"identity":{"isin":"IE00BF4RFH31","fundName":"iShares MSCI World Small Cap UCITS ETF","benchmark":"MSCI World Small Cap Index (Net)","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Base Currency","includeTypeColumn":false},"reportedWeight":100.15,"positiveValue":8739074173.1,"negativeValue":8.33},{"isin":"IE00B2QWCY14","productId":"251920","expectedEquityCount":643,"expectedSourceRows":652,"identity":{"isin":"IE00B2QWCY14","fundName":"iShares S&P SmallCap 600 UCITS ETF","benchmark":"S&P 600 Small Cap Index (NET)","currency":"USD","income":"Distributing","baseCurrencyLabel":"Base Currency","includeTypeColumn":true},"reportedWeight":100.1,"positiveValue":2415797706.5,"negativeValue":11490520.99},{"isin":"IE00BZCQB185","productId":"297617","expectedEquityCount":168,"expectedSourceRows":173,"identity":{"isin":"IE00BZCQB185","fundName":"iShares MSCI India UCITS ETF","benchmark":"MSCI India Index (Net)","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Base Currency","includeTypeColumn":false},"reportedWeight":100.03,"positiveValue":5782685167.54,"negativeValue":0},{"isin":"IE000I8KRLL9","productId":"319084","expectedEquityCount":270,"expectedSourceRows":317,"identity":{"isin":"IE000I8KRLL9","fundName":"iShares MSCI Global Semiconductors UCITS ETF","benchmark":"MSCI ACWI IMI Semiconductors & Semiconductor Equipment ESG Screened Capped Index (USD)","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Base Currency","includeTypeColumn":false},"reportedWeight":99.97,"positiveValue":5383843247.5199995,"negativeValue":49003002.8},{"isin":"IE00B1XNHC34","productId":"251911","expectedEquityCount":103,"expectedSourceRows":174,"identity":{"isin":"IE00B1XNHC34","fundName":"iShares Global Clean Energy Transition UCITS ETF","benchmark":"S&P Global Clean Energy Transition Index in USD (Net)","currency":"USD","income":"Distributing","baseCurrencyLabel":"Base Currency","includeTypeColumn":true},"reportedWeight":100.01,"positiveValue":2782531625.56,"negativeValue":2666900.69},{"isin":"IE00B53SZB19","productId":"253741","expectedEquityCount":101,"expectedSourceRows":109,"identity":{"isin":"IE00B53SZB19","fundName":"iShares NASDAQ 100 UCITS ETF","benchmark":"NASDAQ 100 Index","currency":"USD","income":"Accumulating","baseCurrencyLabel":"Fund Base Currency","includeTypeColumn":true},"reportedWeight":100,"positiveValue":30067271275.77,"negativeValue":8.09}];
const output=process.env.CSPX_EVIDENCE_DIR;assert.ok(output);await mkdir(output,{recursive:true});
const original=JSON.parse(await readFile("public-bodies/report.json","utf8"));
const report={sourceCommit:process.env.SOURCE_COMMIT,networkRequests:0,originalRun:48860273692,funds:[]};
for(const contract of contracts){
 const feed=ISHARES_FEEDS.find(f=>f.isin===contract.isin);
 const observed=feed.productId==="253743"?original.live.requests.at(-1):original.otherFunds.find(x=>x.isin===feed.isin).requests[0];
 assert.equal(observed.status,200);
 const bytes=await readFile("public-bodies/"+feed.productId+".xml");
 assert.equal(bytes.length,observed.bytes);assert.equal(createHash("sha256").update(bytes).digest("hex"),observed.sha256);
 const xml=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
 const evidence={...contract,sourceUrl:observed.url,sha256:observed.sha256,exactOfficialBytes:true};
 let parsed,valuation;
 try{
  const normalized=readIsharesWorkbook(xml,contract.identity);
  const csv=normalized.csv;valuation=normalized.valuation;
  parsed=parseDelimited(csv,",").slice(2);
  assert.equal(parsed.length,contract.expectedSourceRows);
  assert.equal(parsed.filter(r=>r[3]==="Equity").length,contract.expectedEquityCount);
  const published=parsed.reduce((n,r)=>n+Number(r[5]),0);
  const positive=parsed.reduce((n,r)=>n+Math.max(0,Number(r[4])),0);
  const negative=parsed.reduce((n,r)=>n+Math.max(0,-Number(r[4])),0);
  assert.ok(Math.abs(published-contract.reportedWeight)<1e-7);
  assert.ok(Math.abs(positive-contract.positiveValue)<0.01);assert.ok(Math.abs(negative-contract.negativeValue)<0.01);
  Object.assign(evidence,{published,positive,negative,negativeRatio:negative/positive,
   independentFundNav:valuation.netAssetsOfFund,signedValue:positive-negative,
   navRelativeDeviation:Math.abs(positive-negative-valuation.netAssetsOfFund)/valuation.netAssetsOfFund});
  const approved=isharesAlternateSourceUrls(feed)[0];
  const rows=parseIsharesHoldingsCsv(csv,feed,feed.isin,true,approved?valuation:undefined);
  const stock=rows.filter(r=>r.kind==="stock");
  assert.equal(rows.length,parsed.filter(r=>Number(r[4])>0).length,"each positive source row retained once");
  assert.equal(new Set(stock.map(r=>r.securitySymbol)).size,stock.length);
  assert.ok(rows.every(r=>r.fundIsin===feed.isin&&r.asOf==="2026-12-10"&&!r.securityIsin&&!r.securitySedol&&!r.issuerLocation));
  const weight=rows.reduce((n,r)=>n+r.weightPct,0);
  assert.ok(Math.abs(weight-Math.min(100,published))<1e-7);
  if(approved){
   assert.equal(observed.url,approved);
   const calls=[];
   const result=await fetchIsharesHoldings(feed,feed.isin,true,async(url,init)=>{
    calls.push(url);assert.equal(init.redirect,"manual");assert.equal(init.credentials,"omit");
    const response=url===feed.url?new Response("Unknown site:uk",{status:400}):new Response(xml,{headers:{"content-type":observed.contentType}});
    if(url!==feed.url)assert.equal(url,approved);
    Object.defineProperty(response,"url",{value:url});return response;
   },{cachePolicy:"diagnostic"});
   assert.deepEqual(calls,[feed.url,approved]);assert.equal(result.sourceUrl,approved);
   assert.deepEqual(result.rows.map(r=>({...r,source:null})),rows.map(r=>({...r,source:null})));
  }
  report.funds.push({...evidence,validated:true,productionEnabled:!!approved,positiveRows:rows.length,stockRows:stock.length,
   weightPct:weight,uncoveredPct:Math.max(0,100-weight),rowScopedStocks:stock.filter(r=>/@WORKBOOK(?:-\d+)?#ROW\d+$/.test(r.securitySymbol)).length});
 }catch(error){
  const mismatch=parsed?(()=>{
   const published=parsed.reduce((n,r)=>n+Number(r[5]),0);
   const net=parsed.reduce((n,r)=>n+Number(r[4]),0);
   return parsed.map((r,i)=>({worksheetRow:i+4,symbol:r[0],name:r[1],publishedWeight:Number(r[5]),
    expectedWeight:valuation?(Number(r[4])/valuation.netAssetsOfFund)*100:published*Number(r[4])/net,
    tolerance:Math.max(.05,Math.abs(valuation?(Number(r[4])/valuation.netAssetsOfFund)*100:published*Number(r[4])/net)*.005)}))
    .filter(r=>Math.abs(r.publishedWeight-r.expectedWeight)>r.tolerance).slice(0,5);
  })():[];
  report.funds.push({...evidence,validated:false,productionEnabled:!!isharesAlternateSourceUrls(feed)[0],error:String(error),weightMismatches:mismatch});
 }
}
for(const isin of ["IE00B5BMR087","IE00B4L5Y983","IE00B6R52259","IE00BKM4GZ66","IE00BF4RFH31","IE00BZCQB185","IE00B53SZB19"]){
 assert.equal(report.funds.find(f=>f.isin===isin).validated,true);
 assert.equal(report.funds.find(f=>f.isin===isin).productionEnabled,true);
}
for(const isin of ["IE00B2QWCY14","IE000I8KRLL9","IE00B1XNHC34"]){
 assert.equal(report.funds.find(f=>f.isin===isin).validated,false);
 assert.equal(report.funds.find(f=>f.isin===isin).productionEnabled,false);
}
assert.match(report.funds.find(f=>f.isin==="IE000I8KRLL9").error,/významné záporné/);
console.log(JSON.stringify(report,null,2));
await writeFile(output+"/all-contracts.json",JSON.stringify(report,null,2)+"\n");
