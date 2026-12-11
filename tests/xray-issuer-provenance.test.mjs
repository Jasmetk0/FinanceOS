import test from "node:test";
import assert from "node:assert/strict";
import {ISHARES_FEEDS,fetchIsharesHoldings,isharesAlternateSourceUrls,parseIsharesHoldingsCsv} from "../lib/xray/auto-ishares.ts";
import {reconcileIssuerRowsIndependently,describeIssuerCoverage} from "../lib/xray/issuer-reliability.ts";
import {buildIssuerCache,validateIssuerCache,expireIssuerSnapshots,MAX_CACHE_AGE_MS} from "../lib/xray/issuer-cache.ts";
import {workbookFixture,workbookIdentity} from "./fixtures/ishares-workbook.mjs";

const DAY=86_400_000,T=Date.parse("2026-12-11T10:00:00Z");
const A=ISHARES_FEEDS.find(f=>f.isin==="IE00B5BMR087");
const B=ISHARES_FEEDS.find(f=>f.isin==="IE00BZCQB185");
const identityB={isin:B.isin,fundName:"iShares MSCI India UCITS ETF",
 benchmark:"MSCI India Index (Net)",currency:"USD",income:"Accumulating"};
const sourceA=isharesAlternateSourceUrls(A)[0],sourceB=isharesAlternateSourceUrls(B)[0];
const stamp=time=>new Date(time).toISOString();
const cloned=value=>JSON.parse(JSON.stringify(value));
const entry=(snapshot,isin)=>snapshot.funds.find(f=>f.isin===isin);
function status(feed,rows,url,extra={}){
 return {isin:feed.isin,symbol:feed.isin,status:"ok",asOf:rows[0].asOf,
  holdings:rows.length,fetchedAt:stamp(T),cached:false,sourceUrl:url,sourceKind:"official",...extra};
}
function view(snapshot,retained=[],regressed=[],saved=false,now=T){
 return describeIssuerCoverage(snapshot.funds,snapshot.rows,retained,regressed,saved,now);
}
function refresh(previous,incoming,funds,now){
 const reconciled=reconcileIssuerRowsIndependently(previous.rows,incoming,funds,now);
 const snapshot=buildIssuerCache(reconciled.rows,reconciled.funds,reconciled.retainedIsins,previous,now);
 return {reconciled,snapshot};
}
function restore(snapshot,now){
 const result=validateIssuerCache(cloned(snapshot),now);
 assert.ok(result,"Serialized cache must restore");
 return result;
}
async function workbook(feed,identity){
 const calls=[];
 const downloaded=await fetchIsharesHoldings(feed,feed.isin,true,async url=>{
  calls.push(url);
  if(url===feed.url)return new Response("",{status:400});
  assert.equal(url,isharesAlternateSourceUrls(feed)[0]);
  return new Response(workbookFixture({identity}),{headers:{"content-type":"application/vnd.ms-excel"}});
 });
 assert.deepEqual(calls,[feed.url,downloaded.sourceUrl]);
 const fund=status(feed,downloaded.rows,downloaded.sourceUrl);
 const result=reconcileIssuerRowsIndependently([],downloaded.rows,[fund],T);
 return buildIssuerCache(result.rows,result.funds,result.retainedIsins,null,T);
}
function csvRows(feed,date,symbol="S"){
 const csv=["Fund Holdings as of,"+date,
  "Ticker,Name,Asset Class,Market Value,Weight (%),Exchange,Location",
  ...Array.from({length:10},(_,i)=>symbol+i+",Synthetic "+i+",Equity,100,10,,")].join("\n");
 return parseIsharesHoldingsCsv(csv,feed,feed.isin,true);
}
const initialA=await workbook(A,workbookIdentity);
const initialB=await workbook(B,identityB);

test("retained workbook keeps its used URL through failed refresh, immediate coverage and serialize/restore",()=>{
 const before=cloned(initialA),original=JSON.stringify(before);
 assert.equal(entry(before,A.isin).usedSource.url,sourceA);
 const failed={isin:A.isin,symbol:A.isin,status:"error",error:"Synthetic failure",
  sourceUrl:A.url,sourceKind:"third-party-archive",fetchedAt:stamp(T+DAY),
  usedSource:{url:A.url,kind:"third-party-archive"}};
 const {snapshot,reconciled}=refresh(before,[],[failed],T+DAY);
 assert.deepEqual(snapshot.rows,before.rows);
 assert.equal(entry(snapshot,A.isin).status,"error");
 assert.equal(entry(snapshot,A.isin).error,failed.error);
 assert.equal(entry(snapshot,A.isin).sourceUrl,A.url,"The attempted response stays separate");
 assert.equal(entry(snapshot,A.isin).fetchedAt,failed.fetchedAt);
 assert.deepEqual(entry(snapshot,A.isin).usedSource,{url:sourceA,kind:"official"});
 assert.equal(snapshot.savedAtByIsin[A.isin],before.savedAtByIsin[A.isin]);
 const immediate=view(snapshot,reconciled.retainedIsins,[],false,T+DAY)[0];
 assert.equal(immediate.sourceUrl,sourceA);assert.equal(immediate.sourceKind,"official");
 assert.equal(immediate.origin,"retained");assert.equal(immediate.count,before.rows.length);
 const loaded=restore(snapshot,T+2*DAY),shown=view(loaded,[],[],true,T+2*DAY)[0];
 assert.equal(shown.sourceUrl,sourceA);assert.equal(shown.fund.status,"error");
 assert.deepEqual(loaded.rows,before.rows);
 assert.equal(loaded.savedAtByIsin[A.isin],before.savedAtByIsin[A.isin]);
 const again=refresh(loaded,[],[{isin:A.isin,symbol:A.isin,status:"error"}],T+3*DAY).snapshot;
 assert.equal(entry(again,A.isin).usedSource.url,sourceA);
 assert.equal(again.savedAtByIsin[A.isin],before.savedAtByIsin[A.isin]);
 assert.equal(JSON.stringify(before),original,"Previous cache is never mutated");
});

test("rollback response with a different source keeps the old workbook provenance and old expiry",()=>{
 const older=csvRows(A,"09/Dec/2026","OLD");
 const attempted=status(A,older,A.url,{fetchedAt:stamp(T+DAY)});
 const {snapshot,reconciled}=refresh(initialA,older,[attempted],T+DAY);
 assert.deepEqual(reconciled.regressedIsins,[A.isin]);
 const metadata=entry(snapshot,A.isin);
 assert.equal(metadata.status,"ok","Response status must not be falsified");
 assert.equal(metadata.asOf,"2026-12-09");assert.equal(metadata.sourceUrl,A.url);
 assert.equal(metadata.usedSource.url,sourceA);
 const displayed=view(snapshot,reconciled.retainedIsins,reconciled.regressedIsins,false,T+DAY)[0];
 assert.equal(displayed.origin,"regressed");assert.equal(displayed.asOf,"2026-12-10");
 assert.equal(displayed.sourceUrl,sourceA);
 const loaded=restore(snapshot,T+2*DAY);
 assert.equal(view(loaded,[],[],true,T+2*DAY)[0].sourceUrl,sourceA);
 assert.equal(loaded.savedAtByIsin[A.isin],initialA.savedAtByIsin[A.isin]);
});

test("source metadata is isolated by ISIN and a successful replacement adopts only its own source",()=>{
 const previous=buildIssuerCache([...initialA.rows,...initialB.rows],
  [...initialA.funds,...initialB.funds],[],null,T);
 const freshB=csvRows(B,"11/Dec/2026","NEW");
 const failedA={isin:A.isin,symbol:A.isin,status:"error",sourceUrl:sourceB,
  usedSource:{url:sourceB,kind:"official"}};
 const {snapshot,reconciled}=refresh(previous,freshB,
  [status(B,freshB,B.url,{fetchedAt:stamp(T+DAY)}),failedA],T+DAY);
 assert.deepEqual(reconciled.retainedIsins,[A.isin]);
 assert.equal(entry(snapshot,A.isin).usedSource.url,sourceA);
 assert.equal(entry(snapshot,B.isin).usedSource.url,B.url);
 assert.equal(snapshot.savedAtByIsin[A.isin],stamp(T));
 assert.equal(snapshot.savedAtByIsin[B.isin],stamp(T+DAY));
 const loaded=restore(snapshot,T+2*DAY);
 const shown=new Map(view(loaded,[],[],true,T+2*DAY).map(f=>[f.fund.isin,f.sourceUrl]));
 assert.equal(shown.get(A.isin),sourceA);assert.equal(shown.get(B.isin),B.url);
 const sold=refresh(loaded,[],[{isin:B.isin,symbol:B.isin,status:"error"}],T+3*DAY).snapshot;
 assert.ok(sold.rows.every(r=>r.fundIsin===B.isin));
 assert.deepEqual(sold.funds.map(f=>f.isin),[B.isin]);
 assert.equal(entry(sold,B.isin).usedSource.url,B.url);
});

test("legacy URLs are adopted only when a successful response is tied to the validated used rows",()=>{
 const legacy=cloned(initialA);
 delete legacy.funds[0].usedSource;
 const proved=restore(legacy,T);
 assert.equal(entry(proved,A.isin).usedSource.url,sourceA);
 for(const patch of [
  {sourceUrl:undefined},
  {status:"error",sourceUrl:A.url},
  {asOf:"2026-12-09",sourceUrl:A.url},
  {holdings:legacy.rows.length-1,sourceUrl:A.url},
  {asOf:undefined,holdings:undefined,sourceUrl:A.url},
 ]){
  const unknown=cloned(legacy);Object.assign(unknown.funds[0],patch);
  const loaded=restore(unknown,T);
  assert.equal(entry(loaded,A.isin).usedSource,null);
  const result=refresh(loaded,[],[{isin:A.isin,symbol:A.isin,status:"error",sourceUrl:sourceB}],T+DAY).snapshot;
  assert.equal(entry(result,A.isin).usedSource,null);
  assert.equal(view(result,[A.isin],[],false,T+DAY)[0].sourceUrl,null);
 }
 const explicitlyUnknown=cloned(initialA);explicitlyUnknown.funds[0].usedSource=null;
 assert.equal(entry(restore(explicitlyUnknown,T),A.isin).usedSource,null);
});

test("unvalidated or replaced previous rows cannot lend source metadata to retained rows",()=>{
 const corrupt=cloned(initialA);corrupt.rows[0].weightPct=101;
 assert.equal(validateIssuerCache(corrupt,T),null);
 const fallback=buildIssuerCache(initialA.rows,[{isin:A.isin,symbol:A.isin,status:"error"}],[A.isin],corrupt,T+DAY);
 assert.equal(entry(fallback,A.isin).usedSource,null);
 const changed=initialA.rows.map(r=>({...r,source:"Different source with identical date and count"}));
 const notTheSavedRows=buildIssuerCache(changed,[{isin:A.isin,symbol:A.isin,status:"error"}],[A.isin],initialA,T+DAY);
 assert.equal(entry(notTheSavedRows,A.isin).usedSource,null);
 for(const source of [{url:"javascript:alert(1)"},{url:"http://issuer.invalid"},{url:sourceA,kind:"invented"},42,[]]){
  const invalid=cloned(initialA);invalid.funds[0].usedSource=source;
  assert.equal(validateIssuerCache(invalid,T),null);
 }
 const orphan=cloned(initialA);orphan.rows=[];orphan.savedAtByIsin={};orphan.funds[0].status="error";
 assert.equal(validateIssuerCache(orphan,T),null);
 const borrowed=cloned(initialA);borrowed.funds[0].isin=B.isin;
 assert.equal(validateIssuerCache(borrowed,T),null);
});

test("proxy/archive labels follow used provenance and expiry never renews retained sources",()=>{
 for(const kind of ["proxy-model","third-party-archive"]){
  const previous=cloned(initialA);
  previous.funds[0].sourceKind=kind;previous.funds[0].usedSource.kind=kind;
  const {snapshot,reconciled}=refresh(previous,[],[{isin:A.isin,symbol:A.isin,status:"error",sourceKind:"official"}],T+30*DAY);
  const shown=view(snapshot,reconciled.retainedIsins,[],false,T+30*DAY)[0];
  assert.equal(shown.sourceUrl,sourceA);assert.equal(shown.sourceKind,kind);
  assert.equal(shown.fund.sourceKind,"official","Latest attempt remains unmodified");
  assert.equal(snapshot.savedAtByIsin[A.isin],stamp(T));
  const boundary=expireIssuerSnapshots(snapshot,T+MAX_CACHE_AGE_MS);
  assert.equal(boundary,snapshot);
  const expired=expireIssuerSnapshots(snapshot,T+MAX_CACHE_AGE_MS+1);
  assert.deepEqual(expired.rows,[]);
  assert.equal(view(expired,[],[],true,T+MAX_CACHE_AGE_MS+1)[0].sourceUrl,null);
  assert.equal(expired.funds[0].status,"error");
  assert.match(expired.funds[0].error,/vypršela/);
  assert.ok(validateIssuerCache(cloned(expired),T+MAX_CACHE_AGE_MS+1));
 }
});
