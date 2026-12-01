import test from "node:test";
import assert from "node:assert/strict";
import {CASH_FLOW_ALERT_SETTINGS_KEY,parseCashFlowAlertSettings,readCashFlowAlertSettings,saveCashFlowAlertSettings,recoverCashFlowAlertSettings} from "../lib/shared/cash-flow-alert-settings.ts";
function store(initial=null){let value=initial,writes=0;return {getItem(key){assert.equal(key,CASH_FLOW_ALERT_SETTINGS_KEY);return value;},setItem(key,next){assert.equal(key,CASH_FLOW_ALERT_SETTINGS_KEY);value=next;writes++;},count:()=>writes};}
const custom={savingsDropPp:7.5,incomeDropPct:15};
test("absent preference defaults without writes; explicit save roundtrips only thresholds",()=>{
 const s=store(),raw=readCashFlowAlertSettings(s);
 assert.deepEqual(parseCashFlowAlertSettings(raw),{savingsDropPp:5,incomeDropPct:10});
 assert.equal(s.count(),0);
 const next=saveCashFlowAlertSettings(raw,custom,s);
 assert.equal(readCashFlowAlertSettings(s),next);
 assert.deepEqual(JSON.parse(next),{version:1,thresholds:custom});
 assert.deepEqual(parseCashFlowAlertSettings(next),custom);
 assert.equal(s.count(),1);
});
test("stale drafts, corrupt values and invalid thresholds cannot overwrite preferences",()=>{
 const s=store(),old=readCashFlowAlertSettings(s);
 saveCashFlowAlertSettings(old,custom,s);
 assert.throws(()=>saveCashFlowAlertSettings(old,{savingsDropPp:3,incomeDropPct:5},s),/změnilo/);
 assert.equal(s.count(),1);
 assert.throws(()=>saveCashFlowAlertSettings(readCashFlowAlertSettings(s),{savingsDropPp:0,incomeDropPct:10},s),RangeError);
 for(const raw of ["{","null",JSON.stringify({version:2,thresholds:custom}),JSON.stringify({version:1,thresholds:custom,private:"x"}),"x".repeat(1025)]){
   const bad=store(raw);assert.equal(parseCashFlowAlertSettings(raw),null);
   assert.throws(()=>saveCashFlowAlertSettings(raw,custom,bad),/poškozené/);
   assert.equal(bad.count(),0);
   assert.deepEqual(parseCashFlowAlertSettings(recoverCashFlowAlertSettings(raw,bad)),{savingsDropPp:5,incomeDropPct:10});
   assert.equal(bad.count(),1);
 }
});
test("blocked storage is not treated as missing settings or successful recovery",()=>{
 const blocked={getItem(){throw Error("blocked");},setItem(){throw Error("blocked");}};
 const raw=readCashFlowAlertSettings(blocked);
 assert.equal(parseCashFlowAlertSettings(raw),null);
 assert.throws(()=>saveCashFlowAlertSettings(raw,custom,blocked));
 assert.throws(()=>recoverCashFlowAlertSettings(raw,blocked));
});
