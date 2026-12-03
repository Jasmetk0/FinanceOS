import {DatabaseSync} from "node:sqlite";
import {resolve} from "node:path";
import {lstat,open} from "node:fs/promises";
import {parseTrading212Csv} from "../lib/shared/trading212-csv-integrity.ts";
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
 const keys=["orders","dividends","cash"].flatMap(stream=>["complete","cursor","recent_cursor"].map(suffix=>"history_v3:"+stream+":"+suffix));
 keys.push("card_export_backfill_version","card_export_backfill_complete_v3","card_export_backfill_end_v3");
 const state=new Map(db.prepare("SELECT key,value FROM provider_sync_state WHERE provider='trading212' AND key IN ("+keys.map(()=>"?").join(",")+")").all(...keys).map(row=>[row.key,row.value]));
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

// An explicit normalized aggregate CSV, not an assumed broker file format.
// No guessing account mapping, sign conventions, dates or missing groups.
const columns=["account","year","currency","kind","count","signedTotal"];
const groupKey=(account,year,cur,kind)=>JSON.stringify([account,year,cur,kind]);
export function compareCashStatement(evidence,text){
 if(typeof text!=="string"||Buffer.byteLength(text,"utf8")>2*1024*1024)throw Error("Invalid statement input");
 const rows=parseTrading212Csv(text);
 if(rows.length===0)throw Error("Statement has no aggregate rows");
 const accounts=new Set(evidence.accounts.map(a=>a.account));
 const supplied=new Map(),selected=new Set();
 for(const row of rows){
  if(Object.keys(row).length!==columns.length||!columns.every(key=>Object.hasOwn(row,key)))throw Error("Invalid statement columns");
  const {account,year:rawYear,currency:cur,kind,count:rawCount,signedTotal:rawTotal}=row;
  const year=Number(rawYear),count=Number(rawCount),amount=Number(rawTotal);
  if(!accounts.has(account)||!/^\d{4}$/.test(rawYear)||year<1900||year>9999||!currency(cur)||
     !["deposit","withdrawal"].includes(kind)||!/^(?:0|[1-9]\d*)$/.test(rawCount)||!Number.isSafeInteger(count)||
     !/^-?(?:0|[1-9]\d*)(?:\.\d{1,8})?$/.test(rawTotal)||!Number.isFinite(amount)||(count===0&&amount!==0))
   throw Error("Invalid normalized statement row");
  const key=groupKey(account,year,cur,kind);
  if(supplied.has(key))throw Error("Duplicate statement group");
  supplied.set(key,{account,year,currency:cur,kind,count,signedTotal:amount});
  selected.add(JSON.stringify([account,year]));
 }
 const ledger=new Map(evidence.groups.filter(g=>g.recordedScope==="external"&&g.account!==null&&g.year!==null&&g.nativeCurrency!==null&&selected.has(JSON.stringify([g.account,g.year]))).map(g=>[groupKey(g.account,g.year,g.nativeCurrency,g.kind),g]));
 const keys=[...new Set([...supplied.keys(),...ledger.keys()])].sort();
 const groups=keys.map(key=>{
  const statement=supplied.get(key),stored=ledger.get(key);
  const identity=statement??{account:stored.account,year:stored.year,currency:stored.nativeCurrency,kind:stored.kind};
  const known=stored?.native.knownSignedSum??(stored?null:0);
  const missing=stored?.native.missingCount??0;
  const count=stored?.count??0;
  const delta=statement&&known!==null?known-statement.signedTotal:null;
  if(delta!==null&&!Number.isFinite(delta))throw Error("Statement difference overflow");
  const countDelta=statement?count-statement.count:null;
  // Do not hide fractional differences with an implicit tolerance.
  // Even exact agreement can coexist with duplicate/missing offsetting rows.
  const status=!statement?"not_supplied":missing>0?"missing_native_amount":
   !stored&&statement.count!==0?"no_stored_group":
   countDelta!==0||delta!==0?"difference":"aggregate_equal";
  return {account:identity.account,year:identity.year,currency:identity.currency,kind:identity.kind,
   statement:statement?{count:statement.count,signedTotal:statement.signedTotal}:null,
   stored:{count,knownSignedSum:known,missingCount:missing,unexpectedDirectionCount:stored?.unexpectedNativeDirectionCount??0},
   countDelta,amountDelta:delta,status};
 });
 const statusCounts={aggregate_equal:0,difference:0,not_supplied:0,no_stored_group:0,missing_native_amount:0};
 for(const group of groups)statusCounts[group.status]++;
 return {format:"financeos-trading212-aggregate-comparison-v1",statementComparison:"normalized_aggregate_only",
  completeHistoryProven:false,scope:"supplied_account_year_pairs_only",selectedAccountYears:[...selected].sort().map(key=>JSON.parse(key)),
  statusCounts,groups,review:{coverage:evidence.coverage,unassignedDateCount:evidence.unassignedDateCount,
   unassignedAccountCount:evidence.unassignedAccountCount,invalidCurrencyCount:evidence.invalidCurrencyCount,nonExternalCount:evidence.nonExternalCount}};
}

async function readStatementFile(file){
 // Reject directories, symlinks and special files before opening them.
 const entry=await lstat(file);
 if(!entry.isFile()||entry.isSymbolicLink()||entry.size>2*1024*1024)throw Error("Invalid statement file");
 const handle=await open(file,"r");
 try{
  const info=await handle.stat();
  if(!info.isFile()||info.size>2*1024*1024||info.dev!==entry.dev||info.ino!==entry.ino||info.size!==entry.size)throw Error("Invalid or replaced statement file");
  // Bound actual bytes, including concurrent file growth.
  const buffer=Buffer.alloc(2*1024*1024+1);
  let length=0;
  while(length<buffer.length){
   const {bytesRead}=await handle.read(buffer,length,buffer.length-length,length);
   if(bytesRead===0)break;
   length+=bytesRead;
  }
  const after=await handle.stat();
  if(length>2*1024*1024||length!==info.size||after.size!==info.size||after.mtimeMs!==info.mtimeMs||after.ctimeMs!==info.ctimeMs)throw Error("Statement file changed or too large");
  return new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,length));
 }finally{await handle.close();}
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
  if(![3,4].includes(process.argv.length))throw Error("Select a standalone checkpoint and optional normalized CSV");
  const evidence=await inspectCashReconciliation(process.argv[2]);
  const result=process.argv.length===4?{evidence,comparison:compareCashStatement(evidence,await readStatementFile(process.argv[3]))}:evidence;
  console.log(JSON.stringify(result,null,2));
 }catch{
  console.error("Private cash reconciliation failed. Verify the standalone checkpoint and optional normalized statement CSV.");
  process.exitCode=1;
 }
}
