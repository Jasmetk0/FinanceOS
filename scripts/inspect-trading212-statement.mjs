import {DatabaseSync} from "node:sqlite";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {inspectCheckpoint} from "./inspect-checkpoint.mjs";
import {checkpointHash} from "./checkpoint-manifest.mjs";
import {recordedReportDay} from "../lib/shared/recorded-report-day.ts";
import {trading212HistoryTraversalComplete,trading212ExportBackfillComplete} from "../lib/shared/trading212-history-coverage.mjs";

const finite=value=>typeof value==="number"&&Number.isFinite(value);
const currency=value=>typeof value==="string"&&/^[A-Z]{3}$/.test(value)&&value!=="GBX"&&value!=="XXX"?value:null;
const scope=value=>["external","internal","unclassified","legacy","not_applicable"].includes(value)?value:"unknown";
const total=()=>({knownCount:0,missingCount:0,knownSignedSum:null});
function add(total,value){
 if(!finite(value)){total.missingCount++;return;}
 total.knownCount++;
 const sum=(total.knownSignedSum??0)+value;
 if(!Number.isFinite(sum))throw Error("Aggregate amount overflow");
 total.knownSignedSum=sum;
}

/** Stored ledger evidence only; never claim an independent statement match.
 * No raw provider payload, external identifier, account name or credential read.
 * Preserve every deposit/withdrawal scope, and never mix native currencies. */
export function readCashReconciliationEvidence(db){
 const accounts=new Map(db.prepare("SELECT id,type,currency FROM accounts WHERE provider='trading212' ORDER BY id").all().map((row,i)=>[String(row.id),{
  account:"account-"+(i+1),type:["brokerage","cash","crypto","p2p","bank","other"].includes(row.type)?row.type:"other",
  currency:currency(row.currency)
 }]));
 const state=new Map(db.prepare("SELECT key,value FROM provider_sync_state WHERE provider='trading212'").all().map(row=>[row.key,row.value]));
 const read=key=>state.get(key);
 const groups=new Map();
 let count=0,unassignedDateCount=0,unassignedAccountCount=0,invalidCurrencyCount=0,nonExternalCount=0;
 const rows=db.prepare("SELECT account_id,kind,occurred_at,currency,amount,amount_czk,flow_scope FROM transactions WHERE provider='trading212' AND kind IN ('deposit','withdrawal') ORDER BY occurred_at, id").iterate();
 for(const row of rows){
  count++;
  const account=accounts.get(String(row.account_id))?.account??null;
  const day=recordedReportDay(row.occurred_at);
  const year=day===null?null:Number(day.slice(0,4));
  const nativeCurrency=currency(row.currency),recordedScope=scope(row.flow_scope);
  if(account===null)unassignedAccountCount++;
  if(year===null)unassignedDateCount++;
  if(nativeCurrency===null)invalidCurrencyCount++;
  if(recordedScope!=="external")nonExternalCount++;
  const key=JSON.stringify([account,year,nativeCurrency,row.kind,recordedScope]);
  let group=groups.get(key);
  if(!group){
   group={account,year,nativeCurrency,kind:row.kind,recordedScope,count:0,native:total(),czk:total(),unexpectedNativeDirectionCount:0};
   groups.set(key,group);
  }
  group.count++;
  add(group.native,nativeCurrency===null?null:row.amount);
  add(group.czk,row.amount_czk);
  if(finite(row.amount)&&(row.kind==="deposit"?row.amount<0:row.amount>0))group.unexpectedNativeDirectionCount++;
 }
 const groupsSorted=[...groups.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,value])=>value);
 return {
  format:"financeos-trading212-statement-preparation-v1",
  statementComparison:"not_performed",
  basis:"stored_signed_amounts_and_recorded_calendar_year",
  coverage:{orders:trading212HistoryTraversalComplete(read,["orders"]),dividends:trading212HistoryTraversalComplete(read,["dividends"]),cash:trading212HistoryTraversalComplete(read,["cash"]),csvHistorical:trading212ExportBackfillComplete(read)},
  accounts:[...accounts.values()],count,unassignedDateCount,unassignedAccountCount,invalidCurrencyCount,nonExternalCount,groups:groupsSorted
 };
}

export async function inspectCashReconciliation(input){
 const file=resolve(input);
 const checkpoint=await inspectCheckpoint(file);
 const db=new DatabaseSync(file,{readOnly:true});
 let result;
 try{result=readCashReconciliationEvidence(db);}finally{db.close();}
 if(await checkpointHash(file)!==checkpoint.sha256)throw Error("Checkpoint changed during reconciliation");
 return result;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  if(process.argv.length!==3)throw Error("Select a standalone checkpoint");
  console.log(JSON.stringify(await inspectCashReconciliation(process.argv[2]),null,2));
 }catch{
  console.error("Private cash reconciliation preparation failed. Select an intact standalone FinanceOS checkpoint with current schema.");
  process.exitCode=1;
 }
}
