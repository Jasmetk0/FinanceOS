import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createRequire} from "node:module";
import {join,dirname} from "node:path";
import {writeFile} from "node:fs/promises";
const {address,signatures,remoteErrorMarker}=createRequire(import.meta.url)("./benchmark-phantom-fixture.cjs");
async function post(base,path,body){
 const res=await fetch(base+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(120000)});
 return {status:res.status,body:await res.json()};
}
export async function checkPhantomImport(base,file,asOf){
 assert.ok(file.includes("financeos-bench-phantom-"));
 const db=new DatabaseSync(file);
 try{
  db.exec("PRAGMA busy_timeout=5000;PRAGMA foreign_keys=ON");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM transactions").get().n,0);
  db.prepare("INSERT INTO accounts(id,provider,external_id,name,type,currency,updated_at) VALUES('fixture-kraken','kraken','fixture','Synthetic Kraken','crypto','CZK',?)").run(asOf+"T10:00:00Z");
  const put=db.prepare("INSERT INTO transactions(id,provider,account_id,external_id,kind,occurred_at,currency,amount,quantity,category,flow_scope,raw_json) VALUES(?,'kraken','fixture-kraken',?,'transfer',?,'SOL',-2,-2,'wallet_transfer_out_unclassified','unclassified',?)");
  for(const [i,signature] of signatures.entries())put.run("fixture-"+i,"fixture:"+i,asOf+"T10:0"+i+":00Z",JSON.stringify({financeOsFundingTxid:signature}));
  const connected=await post(base,"/api/connections",{provider:"phantom",address});
  assert.equal(connected.status,200,JSON.stringify(connected.body));
  const sync=()=>post(base,"/api/sync",{provider:"phantom"});
  const sources=()=>db.prepare("SELECT id,category,flow_scope FROM transactions WHERE provider='kraken' ORDER BY id").all().map(r=>[r.id,r.category,r.flow_scope]);
  const mirrors=()=>db.prepare("SELECT external_id,kind,amount,quantity,amount_czk,transfer_value_czk,flow_scope FROM transactions WHERE provider='phantom'").all().map(r=>({...r}));
  const holdings=()=>db.prepare("SELECT quantity,market_value_czk FROM holdings h JOIN accounts a ON a.id=h.account_id WHERE a.provider='phantom'").all().map(r=>({...r}));
  const account=()=>db.prepare("SELECT total_value_czk,raw_json FROM accounts WHERE provider='phantom'").get();
  const first=await sync();assert.equal(first.status,200,JSON.stringify(first.body));
  const detail=first.body.results[0].detail;
  assert.equal(detail.knownValueCzk,4000);assert.equal(detail.chainHistoryMatch.matched,1);
  assert.equal(detail.chainHistoryMatch.historyCompleteToOldestTransfer,false);
  assert.deepEqual(sources(),[["fixture-0","wallet_transfer_out_owned","internal"],["fixture-1","wallet_transfer_out_unclassified","unclassified"],["fixture-2","wallet_transfer_out_unclassified","unclassified"]]);
  const original=mirrors(),positions=holdings();
  assert.deepEqual(original,[{external_id:"kraken-transfer:fixture-0",kind:"transfer",amount:2,quantity:2,amount_czk:null,transfer_value_czk:null,flow_scope:"internal"}]);
  assert.deepEqual(positions,[{quantity:2,market_value_czk:4000}]);assert.equal(account().total_value_czk,4000);
  // Older releases stored raw external error messages. They must not be re-exposed.
  const legacyMarker="SYNTHETIC_LEGACY_CONNECTION_SECRET_456";
  db.prepare("UPDATE connections SET status='error',last_error=? WHERE provider='phantom'").run(legacyMarker);
  const legacy=await fetch(base+"/api/connections");assert.equal(legacy.status,200);
  assert.match(legacy.headers.get("cache-control")??"",/no-store/);
  const legacyBody=await legacy.text();assert.ok(!legacyBody.includes(legacyMarker));
  const legacyConnection=JSON.parse(legacyBody).connections.find(c=>c.provider==="phantom");
  assert.equal(legacyConnection.status,"error");assert.equal(legacyConnection.lastError,"Synchronizace selhala. Citlivé detaily chyby nejsou zobrazeny.");
  const repeat=await sync();assert.equal(repeat.status,200,JSON.stringify(repeat.body));
  assert.deepEqual(mirrors(),original);assert.deepEqual(holdings(),positions);
  await writeFile(join(dirname(file),"fixture-phase"),"token-error");
  const bad=await sync();assert.equal(bad.status,207,JSON.stringify(bad.body));assert.equal(bad.body.results[0].error,"Solana RPC returned an error.");
  assert.ok(!JSON.stringify(bad.body).includes(remoteErrorMarker));
  assert.equal(db.prepare("SELECT last_error FROM connections WHERE provider='phantom'").get()?.last_error,"Solana RPC returned an error.");
  assert.deepEqual(mirrors(),original);assert.deepEqual(holdings(),positions);assert.equal(account().total_value_czk,4000);
  return {provider:"phantom",mocked:true,verifiedMatches:1,unresolvedTransfers:2,archiveIncomplete:true,repeatNoDuplicate:true,tokenProgramErrorPreservesHoldings:true,remoteErrorRedacted:true,legacyConnectionErrorRedacted:true};
 }finally{db.close();}
}
