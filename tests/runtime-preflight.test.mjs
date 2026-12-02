import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {requireSupportedNode,checkRuntime} from "../scripts/runtime-preflight.mjs";
test("runtime preflight rejects old or malformed Node versions",()=>{
 for(const version of ["v18.0.0","v20.19.0","v22.15.0","v23.9.0","24","unknown"])assert.throws(()=>requireSupportedNode(version),/Node.js 24/);
 for(const version of ["v24.0.0","v24.22.3","v25.0.0"])assert.doesNotThrow(()=>requireSupportedNode(version));
});
test("runtime preflight verifies a real in-memory SQLite transaction",async()=>{
 await checkRuntime();
 await assert.rejects(checkRuntime("v24.0.0",async()=>{throw Error("private diagnostic");}),/SQLite runtime failed/);
 await assert.rejects(checkRuntime("v22.0.0",async()=>{throw Error("must not load");}),/Node.js 24/);
});
test("launcher preflight precedes managed process shutdown and dependency installation",()=>{
 const source=readFileSync(new URL("../scripts/start-financeos.ps1",import.meta.url),"utf8").replace(/\r\n/g,"\n");
 const preflight=source.indexOf("$preflightOutput = & $node.Source $preflight");
 const shutdown=source.indexOf("\n        Stop-ManagedProcesses\n");
 assert.ok(preflight>=0 && shutdown>preflight);
 assert.ok(source.indexOf("package-lock.json is missing.")<shutdown);
 const install=source.indexOf("Installing exact npm dependencies");
 assert.ok(install>shutdown);
 const checkpoint=source.indexOf("$checkpointOutput = & $node.Source $checkpointScript $dataDir $previousBuiltRevision $repoSha 2>&1");
 assert.ok(checkpoint>shutdown && checkpoint<install,"checkpoint must follow process shutdown and precede dependency installation");
 assert.ok(source.indexOf("FinanceOS could not create a verified pre-upgrade database checkpoint.")>checkpoint);
});

test("launcher records previous and requested revisions exactly once, with complete error handling",()=>{
 const source=readFileSync(new URL("../scripts/start-financeos.ps1",import.meta.url),"utf8").replace(/\r\n/g,"\n");
 const lines=[
  "function Stop-ManagedProcesses {",
  "        Stop-ManagedProcesses",
  "                $previousBuiltRevision = if ($builtSha -match '^[a-f0-9]{40}$') { $builtSha } else { \"unknown\" }",
  "                $checkpointOutput = & $node.Source $checkpointScript $dataDir $previousBuiltRevision $repoSha 2>&1",
  "                $checkpointExitCode = $LASTEXITCODE",
  "            if ($checkpointExitCode -ne 0) {",
  '            Write-LauncherLog "Installing exact npm dependencies from package-lock.json."',
  '        Write-LauncherLog "Opening FinanceOS."',
 ];
 for(const line of lines)assert.equal(source.split("\n").filter(value=>value===line).length,1,line);
 const call=source.indexOf(lines[3]),check=source.indexOf(lines[5]),install=source.indexOf(lines[6]);
 assert.ok(call<check && check<install);
});

test("browser launch remains default and explicit headless opt-out affects only final browser opening",()=>{
 const source=readFileSync(new URL("../scripts/start-financeos.ps1",import.meta.url),"utf8").replace(/\r\n/g,"\n");
 const branch='    if ($env:FINANCEOS_NO_BROWSER -eq "1") {\n        Write-LauncherLog "FinanceOS ready; browser launch disabled explicitly."\n    } else {\n        Write-LauncherLog "Opening FinanceOS."\n        Start-Process $appUrl\n    }';
 assert.ok(source.includes(branch));
 assert.equal(source.split("Start-Process $appUrl").length,2);
 assert.ok(source.indexOf('Starting background sync worker.')<source.indexOf(branch));
});
