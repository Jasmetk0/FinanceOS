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
 assert.ok(routes().every(r=>r.dev==="lo"));
 report.success=true;
 console.log(JSON.stringify(report,null,2));
}catch(e){report.error=String(e?.message??e).slice(0,1000);throw e;}
finally{await writeFile(reportPath,JSON.stringify(report,null,2)+"\n");}
