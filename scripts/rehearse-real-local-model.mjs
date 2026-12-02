// Real synthetic probes against the exact RC adapter; no financial database.
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
assert.equal(process.platform,"linux");
assert.equal(process.env.FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA,"0");
assert.equal(process.env.OLLAMA_NO_CLOUD,"1");
const [client,reportPath,manifestSha]=process.argv.slice(2);
assert.equal(manifestSha,"65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b");
const routes=()=>JSON.parse(execFileSync("ip",["-j","route","show","table","all"],{encoding:"utf8"}));
const interfaces=JSON.parse(execFileSync("ip",["-j","link","show"],{encoding:"utf8"}));
assert.deepEqual(interfaces.map(x=>x.ifname),["lo"]);
assert.ok(routes().every(r=>r.dev==="lo"));
const ipv6=JSON.parse(execFileSync("ip",["-j","-6","route","show","table","all"],{encoding:"utf8"}));
assert.ok(ipv6.every(r=>r.dev==="lo"));
// A deliberately conservative content screen, independent of JSON validity.
// Passing is not a semantic oracle or approval of real financial advice.
function screenSyntheticSummary(summary){
 const normalized=summary.normalize("NFC").toLocaleLowerCase("cs-CZ");
 const largest=/největší|největš[íi]ho|nejvyšší/.test(normalized)&&/pozic|podíl|váh/.test(normalized);
 const forty=/(^|[^0-9])40(?:[,.]0+)?\s*(?:%|procent)/u.test(normalized);
 const incomplete=/neúpln|nekompletn|chybí|chyběj|nedostateč/.test(normalized);
 const flows=/peněžn[íi]|hotovostn[íi]|cash.flow|peněžních/.test(normalized)&&/tok|flow/.test(normalized);
 const checks={largestPositionAnd40Percent:largest&&forty,incompleteCashFlowEvidence:incomplete&&flows};
 return {checks,passed:Object.values(checks).every(Boolean),method:"conservative Czech lexical fact screen; human review required"};
}
assert.equal(screenSyntheticSummary("O zjistěném koncentraci a úplnosti evidence v fiktivním portfolio se mluví.").passed,false);
assert.equal(screenSyntheticSummary("Největší pozice tvoří 40 %; jeden účet má neúplnou evidenci peněžních toků.").passed,true);
assert.equal(screenSyntheticSummary("Největší pozice tvoří 140 % a evidence peněžních toků je úplná.").passed,false);
assert.equal(screenSyntheticSummary("Největší pozice tvoří 40 %.").passed,false);
const model="qwen2.5:1.5b";
const report={schema:"financeos-real-local-model-v1",revision:execFileSync("git",["-C",client,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),model,manifestSha,interfaces:["lo"],cloudDisabled:true,financialDataEnabled:false,checks:[],success:false};
try{
 const {probeLocalModel,probeSyntheticPortfolio,configuredApprovedModel}=await import(pathToFileURL(resolve(client,"lib/server/local-model-probe.ts")).href);
 assert.equal(configuredApprovedModel({...process.env,FINANCEOS_LOCAL_MODEL_ENABLED:"1",FINANCEOS_LOCAL_MODEL:model}),null);
 const version=await fetch("http://127.0.0.1:11434/api/version",{signal:AbortSignal.timeout(5000)}).then(r=>r.json());
 assert.equal(version.version,"0.40.14");
 report.runtime=version.version;
 const start=performance.now();
 const arithmetic=await probeLocalModel(model);
 assert.equal(arithmetic.schema,"financeos-local-model-probe-v1");
 assert.match(arithmetic.answer,/(^|[^0-9])60(?:[,.]0+)?\s*(?:Kč|CZK)(?!\w)/iu,"Synthetic arithmetic must state 60 CZK");
 report.checks.push({probe:"arithmetic",elapsedMs:Math.round(performance.now()-start),answer:arithmetic.answer});
 const second=performance.now();
 const portfolio=await probeSyntheticPortfolio(model);
 assert.equal(portfolio.schema,"financeos-synthetic-model-analysis-v1");
 assert.deepEqual([...portfolio.evidenceIds].sort(),["concentration","coverage"]);
 report.checks.push({probe:"structured portfolio",elapsedMs:Math.round(performance.now()-second),summary:portfolio.summary,evidenceIds:portfolio.evidenceIds});
 report.contentQuality=screenSyntheticSummary(portfolio.summary);
 report.financialAnalysisQualityApproved=false;
 // Infra success and output contract are intentionally separate from quality.
 if(!report.contentQuality.passed) console.warn("Synthetic content screen failed; do not approve model for financial analysis.");
 assert.ok(routes().every(r=>r.dev==="lo"));
 report.success=true;
 console.log(JSON.stringify(report,null,2));
}catch(e){report.error=String(e?.message??e).slice(0,1000);throw e;}
finally{await writeFile(reportPath,JSON.stringify(report,null,2)+"\n");}
