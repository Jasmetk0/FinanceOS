import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calculateXRay } from "../lib/xray/engine.ts";
import {
  classifyIssuerDate, describeIssuerCoverage, issuerDownloadClock, reconcileIssuerRows, reconcileIssuerRowsIndependently, issuerKey,
  ISSUER_FRESH_DAYS, ISSUER_OLD_DAYS,
} from "../lib/xray/issuer-reliability.ts";
import { buildIssuerCache, validateIssuerCache, expireIssuerSnapshots, MAX_CACHE_AGE_MS } from "../lib/xray/issuer-cache.ts";

const MSFT="US5949181045", VWCE="IE00BK5BQT80", SPYI="IE00B3YLTY66";
const now=Date.parse("2026-10-14T19:00:00Z");
const part=(isin, symbol, weight, asOf="2026-10-13", source="Vanguard",securityIsin=null)=>({
  fundSymbol:isin===VWCE?"VWCE":"SPYI",fundIsin:isin,securitySymbol:symbol,
  securityIsin,securityName:symbol,weightPct:weight,kind:"stock",asOf,source,
});
const fund=(isin,status="ok",asOf="2026-10-13")=>({
  isin,symbol:isin===VWCE?"VWCE":"SPYI",status,asOf,
  fetchedAt:"2026-10-14T18:00:00Z",holdings:1,
});
const holding=(isin,symbol,valueCzk)=>({id:isin,symbol,isin,name:symbol,
  assetClass:"etf",valueCzk,quantity:1,provider:"trading212",accountName:"Invest",canonicalKey:null});

test("issuer freshness is based on actual holdings as-of, never download timestamp",()=>{
  assert.deepEqual(classifyIssuerDate("2026-10-14",now),{state:"fresh",ageDays:0});
  assert.equal(classifyIssuerDate("2026-10-11",now).state,"fresh");
  assert.equal(classifyIssuerDate("2026-10-10",now).state,"aging");
  assert.equal(classifyIssuerDate("2026-10-07",now).state,"aging");
  assert.equal(classifyIssuerDate("2026-10-06",now).state,"stale");
  assert.equal(classifyIssuerDate("2026-10-17",now).state,"future");
  assert.equal(classifyIssuerDate("2026-02-30",now).state,"unknown");
  assert.equal(classifyIssuerDate("",now).state,"unknown");
  assert.equal(ISSUER_FRESH_DAYS,3);
  assert.equal(ISSUER_OLD_DAYS,7);
});

test("one provider failure retains last good rows while other ETF is replaced atomically",()=>{
  const old=[part(VWCE,"NVIDIA",30),part(SPYI,"OLD",70,"2026-10-12","SPDR")];
  const incoming=[part(SPYI,"MSFT",45,"2026-10-14","SPDR",MSFT)];
  const result=reconcileIssuerRows(old,incoming,[fund(VWCE,"error"),fund(SPYI,"ok","2026-10-14")]);
  assert.deepEqual(result.retainedIsins,[VWCE]);
  assert.equal(result.rows.length,2);
  assert.ok(result.rows.some(r=>r.fundIsin===VWCE&&r.securitySymbol==="NVIDIA"));
  assert.ok(result.rows.some(r=>r.fundIsin===SPYI&&r.securitySymbol==="MSFT"));
  assert.ok(!result.rows.some(r=>r.securitySymbol==="OLD"));
  const report=calculateXRay([holding(VWCE,"VWCE",1000),holding(SPYI,"SPYI",1000)],result.rows);
  assert.equal(report.denominatorCzk,2000);
  assert.equal(report.mappedCzk,750);
  assert.equal(report.unallocatedCzk,1250);
  assert.ok(Math.abs(report.denominatorCzk-report.mappedCzk-report.unallocatedCzk)<1e-7);
});

test("a failed complete issuer refresh does not turn previously mapped shares into unknowns",()=>{
  const old=[part(VWCE,"NVDA",10),part(SPYI,"MSFT",30,"2026-10-13","SPDR",MSFT)];
  const result=reconcileIssuerRows(old,[],[fund(VWCE,"error"),fund(SPYI,"error")]);
  assert.equal(result.rows.length,2);
  assert.deepEqual(result.retainedIsins,[VWCE,SPYI]);
  assert.equal(result.rows.find(r=>r.fundIsin===SPYI).securityIsin,MSFT);
});

test("fund no longer held is pruned; errors without history stay unmapped",()=>{
  const result=reconcileIssuerRows([part(VWCE,"NVDA",10)],[],[fund(SPYI,"error")]);
  assert.deepEqual(result.rows,[]);
  assert.deepEqual(result.retainedIsins,[]);
  assert.equal(issuerKey(" ie00bk5bqt80 "),VWCE);
});

test("refuse compromised or inconsistent fetched snapshots without merging partial data",()=>{
  const old=[part(VWCE,"NVDA",10)];
  assert.throws(()=>reconcileIssuerRows(old,[],[fund(VWCE,"ok")]),/nevrátil žádné podklady/);
  assert.throws(()=>reconcileIssuerRows(old,[part(VWCE,"NVDA",10)],[fund(SPYI,"ok")]),/bez úspěšně/);
  assert.throws(()=>reconcileIssuerRows(old,[part(VWCE,"NVDA",10)],[fund(VWCE,"ok","2026-10-14")]),/datum emitenta/);
  assert.throws(()=>reconcileIssuerRows(old,[],[fund(VWCE,"error"),fund(VWCE,"error")]),/Duplicitní/);
  assert.throws(()=>reconcileIssuerRows(old,[
    part(VWCE,"NVDA",50),part(VWCE,"MSFT",60),
  ],[fund(VWCE,"ok")]),/překračuje 100/);
  assert.throws(()=>reconcileIssuerRows(old,[
    part(VWCE,"NVDA",10,"2026-10-13"),part(VWCE,"MSFT",10,"2026-10-12"),
  ],[fund(VWCE,"ok","")]),/více dat/);
});

test("browser cache rejects data older than 60 days and corrupted rows",()=>{
  const payload={version:1,savedAt:"2026-10-14T18:00:00Z",
    rows:[part(VWCE,"NVDA",10)],funds:[fund(VWCE)]};
  assert.equal(validateIssuerCache(payload,now)?.rows.length,1);
  assert.equal(validateIssuerCache({...payload,savedAt:"2026-08-01T18:00:00Z"},now),null);
  assert.equal(validateIssuerCache({...payload,savedAt:"2030-01-01T00:00:00Z"},now),null);
  assert.equal(validateIssuerCache({...payload,version:2},now),null);
  assert.equal(validateIssuerCache({...payload,rows:[part(VWCE,"NVDA",125)]},now),null);
});

test("X-Ray stores issuer backups separately and does not touch accounting ledger",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const store=read("lib/xray/issuer-cache.ts");
  const ui=read("components/xray-auto-sync.tsx");
  assert.ok(store.includes('const CACHE_KEY="automatic-issuer-snapshots-v1"'));
  assert.ok(ui.includes("loadCachedIssuerSnapshots()"));
  assert.ok(ui.includes("reconcileIssuerRowsIndependently(rowsRef.current,value.rows,value.funds)"));
  assert.ok(ui.includes("storeCachedIssuerSnapshots(snapshot)"));
  assert.ok(ui.includes("writes.enqueue("));
  assert.ok(ui.includes("gate.begin(parent)"));
  assert.ok(ui.includes("retainedIsins"));
  assert.ok(ui.includes("Složení k:"));
  assert.ok(!store.includes("getDb("));
  assert.ok(!store.includes("credentials"));
});

test("stored issuer groups are coherent even when last attempt differs from retained snapshot",()=>{
  const base={version:1,savedAt:"2026-10-14T18:00:00Z",
    rows:[part(VWCE,"NVDA",10),part(VWCE,"MSFT",15)],
    funds:[{...fund(VWCE,"error","2026-10-12"),holdings:0}]};
  assert.ok(validateIssuerCache(base,now));
  assert.ok(validateIssuerCache({...base,funds:[{...fund(VWCE,"ok","2026-10-12"),holdings:1}]},now));
  const bad=[
    {...base,funds:[]},
    {...base,funds:[fund(VWCE),fund(VWCE)]},
    {...base,funds:[{...fund(VWCE),identityOnly:true}]},
    {...base,funds:[{...fund(VWCE),sourceUrl:"javascript:alert(1)"}]},
    {...base,rows:[base.rows[0],{...base.rows[1],source:"Other source"}]},
    {...base,rows:[base.rows[0],{...base.rows[1],asOf:"2026-10-12"}]},
    {...base,rows:[base.rows[0],{...base.rows[1],exposureBasis:"reference-index"}]},
    {...base,rows:[{...base.rows[0],asOf:"2026-02-30"}]},
    {...base,rows:[{...base.rows[0],asOf:"2026-10-17"}]},
    {...base,rows:[],funds:[fund(VWCE)]},
  ];
  for(const payload of bad)assert.equal(validateIssuerCache(payload,now),null);
});

test("per-fund persistence clocks keep successful funds when a failed fund expires",()=>{
  const firstAt=Date.parse("2026-10-14T18:00:00Z");
  const later=Date.parse("2026-12-10T18:00:00Z");
  const restart=Date.parse("2026-12-15T18:00:00Z");
  const legacy={version:1,savedAt:new Date(firstAt).toISOString(),rows:[part(VWCE,"NVDA",10),part(SPYI,"MSFT",15)],funds:[fund(VWCE),fund(SPYI)]};
  const rows=[legacy.rows[0],part(SPYI,"MSFT",20,"2026-12-09","SPDR")];
  const next=buildIssuerCache(rows,[fund(VWCE,"error"),fund(SPYI,"ok","2026-12-09")],[VWCE],legacy,later);
  assert.equal(next.savedAtByIsin[VWCE],legacy.savedAt);
  assert.equal(next.savedAtByIsin[SPYI],new Date(later).toISOString());
  const restored=validateIssuerCache(next,restart);
  assert.deepEqual(restored.rows,[rows[1]]);
  assert.deepEqual(Object.keys(restored.savedAtByIsin),[SPYI]);
  assert.equal(restored.funds[0].status,"error");
  assert.ok(validateIssuerCache(restored,restart));
  assert.equal(validateIssuerCache({...next,savedAtByIsin:{[VWCE]:legacy.savedAt}},restart),null);
  const cached=buildIssuerCache([rows[1]],[{...fund(SPYI),cached:true,fetchedAt:legacy.savedAt}],[],null,later);
  assert.equal(cached.savedAtByIsin[SPYI],legacy.savedAt);
  assert.deepEqual(validateIssuerCache(cached,restart).rows,[]);
});

test("live issuer rows enforce the same identity-only role as persisted snapshots",()=>{
 const owned=part(SPYI,"MSFT",15,"2026-10-13","SPDR",MSFT);
 const reference={...owned,source:owned.source+"; identity-only reference"};
 const ownedFund=fund(SPYI),referenceFund={...ownedFund,identityOnly:true};
 assert.throws(()=>reconcileIssuerRows([], [reference],[ownedFund],now),/identifikační role/);
 assert.throws(()=>reconcileIssuerRows([], [owned],[referenceFund],now),/identifikační role/);
 assert.deepEqual(reconcileIssuerRows([], [reference],[referenceFund],now).rows,[reference]);
 assert.deepEqual(reconcileIssuerRows([], [owned],[ownedFund],now).rows,[owned]);
 assert.throws(()=>reconcileIssuerRows([], [reference],[{...referenceFund,identityOnly:"true"}],now),RangeError);
 assert.throws(()=>reconcileIssuerRowsIndependently([],[],[{...referenceFund,identityOnly:"true"}],now),RangeError);
 const incoming=[reference,part(VWCE,"NVDA",20,"2026-10-13")];
 const result=reconcileIssuerRowsIndependently([owned],incoming,[ownedFund,fund(VWCE)],now);
 assert.deepEqual(result.retainedIsins,[SPYI]);
 assert.equal(result.funds[0].status,"error");
 assert.equal(result.funds[1].status,"ok");
 assert.deepEqual(result.rows,[owned,incoming[1]]);
 const noCompatible=reconcileIssuerRowsIndependently([reference],[reference],[ownedFund],now);
 assert.deepEqual(noCompatible.rows,[]);
 assert.equal(noCompatible.funds[0].status,"error");
 const mixed=[owned,{...reference,securitySymbol:"OTHER",securityIsin:null,securityName:"Other"}];
 assert.deepEqual(reconcileIssuerRows(mixed,[],[fund(SPYI,"error")],now).rows,[]);
});

test("issuer display derives coverage from used rows instead of download metadata",()=>{
 const rows=[part(VWCE,"NVDA",10,"2026-10-13","Saved issuer"),
   part(VWCE,"MSFT",15,"2026-10-13","Saved issuer"),
   part(SPYI,"MSFT",20,"2026-10-14","SPDR")];
 const metadata=[{...fund(VWCE,"ok","2026-10-01"),holdings:999},
   {...fund(SPYI,"ok","2026-10-14"),cached:true,holdings:1}];
 const view=describeIssuerCoverage(metadata,rows,[VWCE],[VWCE],false,now);
 assert.deepEqual(view.map(v=>[v.asOf,v.count,v.origin,v.freshness.state,v.issue]),[
   ["2026-10-13",2,"regressed","fresh",true],
   ["2026-10-14",1,"server-cache","fresh",true],
 ]);
 assert.equal(view[0].source,"Saved issuer");
 assert.equal(view[0].fund.asOf,"2026-10-01");
 const missing=describeIssuerCoverage(metadata,[],[],[],false,now);
 assert.ok(missing.every(v=>v.asOf===null&&v.count===0&&v.origin==="missing"&&v.issue));
 const outage=describeIssuerCoverage(metadata,rows,[],[],true,now);
 assert.ok(outage.every(v=>v.origin==="retained"&&v.issue));
 const live=[{...metadata[1],cached:false}];
 const before=describeIssuerCoverage(live,[rows[2]],[],[],false,now)[0];
 const after=describeIssuerCoverage(live,[rows[2]],[],[],false,now+8*86400000)[0];
 assert.equal(before.origin,"download");assert.equal(before.issue,false);
 assert.equal(after.freshness.state,"stale");assert.equal(after.issue,true);
});

test("open-session expiry removes only expired groups and never renews clocks",()=>{
 const old=Date.parse("2026-10-14T18:00:00Z");
 const recent=old+30*86400000;
 const a=part(VWCE,"NVDA",40),b=part(SPYI,"MSFT",50,"2026-11-12","SPDR");
 const initial=buildIssuerCache([a],[fund(VWCE)],[],null,old);
 const snapshot=buildIssuerCache([a,b],[fund(VWCE,"error"),fund(SPYI,"ok","2026-11-12")],[VWCE],initial,recent);
 const before=JSON.stringify(snapshot);
 assert.equal(expireIssuerSnapshots(snapshot,old+MAX_CACHE_AGE_MS),snapshot);
 const after=expireIssuerSnapshots(snapshot,old+MAX_CACHE_AGE_MS+1);
 assert.deepEqual(after.rows,[b]);
 assert.equal(after.funds[0].status,"error");
 assert.match(after.funds[0].error,/vypršela/);
 assert.equal(after.savedAt,snapshot.savedAt);
 assert.deepEqual(after.savedAtByIsin,{[SPYI]:new Date(recent).toISOString()});
 assert.equal(JSON.stringify(snapshot),before);
 assert.equal(expireIssuerSnapshots(after,old+MAX_CACHE_AGE_MS+1),after);
 const report=calculateXRay([holding(VWCE,"VWCE",1000),holding(SPYI,"SPYI",1000)],after.rows);
 assert.equal(report.denominatorCzk,2000);
 assert.equal(report.mappedCzk,500);
 assert.equal(report.unallocatedCzk,1500);
 assert.deepEqual(expireIssuerSnapshots(after,recent+MAX_CACHE_AGE_MS+1).rows,[]);
 const legacy={version:1,savedAt:new Date(old).toISOString(),rows:[a],funds:[fund(VWCE)]};
 assert.deepEqual(expireIssuerSnapshots(legacy,old+MAX_CACHE_AGE_MS+1).rows,[]);
 assert.deepEqual(expireIssuerSnapshots({...snapshot,savedAtByIsin:{[SPYI]:new Date(recent).toISOString()}},recent).rows,[b]);
});

test("malformed cached clock is isolated per fund before publishing issuer snapshots",()=>{
 const old=part(VWCE,"NVDA",10);
 const fresh=part(SPYI,"MSFT",40,"2026-10-14","SPDR");
 const invalids=[{cached:true,fetchedAt:undefined},{cached:true,fetchedAt:"invalid"},
   {cached:true,fetchedAt:new Date(now+61000).toISOString()},{cached:"true"}];
 const initial=buildIssuerCache([old],[fund(VWCE)],[],null,now-86400000);
 for(const patch of invalids){
   const bad={...fund(VWCE),...patch};
   assert.throws(()=>issuerDownloadClock(bad,now),RangeError);
   const result=reconcileIssuerRowsIndependently([old],[{...old,weightPct:20},fresh],[bad,fund(SPYI,"ok","2026-10-14")],now);
   assert.deepEqual(result.rows,[old,fresh]);
   assert.deepEqual(result.retainedIsins,[VWCE]);
   assert.equal(result.funds[0].status,"error");
   assert.equal(result.funds[1].status,"ok");
   const next=buildIssuerCache(result.rows,result.funds,result.retainedIsins,initial,now);
   assert.equal(next.savedAtByIsin[VWCE],initial.savedAtByIsin[VWCE]);
   assert.equal(next.savedAtByIsin[SPYI],new Date(now).toISOString());
 }
 assert.equal(issuerDownloadClock({...fund(VWCE),cached:true,fetchedAt:new Date(now+30000).toISOString()},now),now);
 assert.equal(issuerDownloadClock({...fund(VWCE),cached:true,fetchedAt:new Date(now-86400000).toISOString()},now),now-86400000);
 assert.equal(issuerDownloadClock({...fund(VWCE),cached:false,fetchedAt:undefined},now),now);
});
