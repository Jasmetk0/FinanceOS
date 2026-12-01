import {existsSync} from "node:fs";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {spawn} from "node:child_process";
import {parsePreviewArgs,createPreviewEnvironment} from "./preview-config.mjs";

async function main(){
  const options=parsePreviewArgs(process.argv.slice(2));
  if(options.help){
    console.log("Usage: node scripts/preview.mjs [--port 3001]\nRun an existing production build on loopback with a new, empty data directory. No Git update, dependency install or background worker.");
    return;
  }
  const repoRoot=resolve(fileURLToPath(new URL("..",import.meta.url)));
  const next=join(repoRoot,"node_modules","next","dist","bin","next");
  if(!existsSync(join(repoRoot,".next","BUILD_ID"))||!existsSync(next))
    throw new Error("Build the intended revision in a separate checkout with npm ci and npm run build first.");
  const {dataDir,env}=createPreviewEnvironment();
  console.log("FinanceOS PREVIEW — not your normal profile.");
  console.log("URL (after Next reports ready): http://127.0.0.1:"+options.port);
  console.log("Fresh data directory: "+dataDir);
  console.log("Use synthetic data; do not connect live brokerage credentials. External price fetching is disabled, but explicit provider actions may still access the network.");
  console.log("No background sync worker is launched. The preview directory is retained after exit.");
  const child=spawn(process.execPath,[next,"start","--hostname","127.0.0.1","--port",String(options.port)],{
    cwd:repoRoot,env,stdio:"inherit",windowsHide:true,
  });
  const forward=()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();};
  process.on("SIGINT",forward);
  process.on("SIGTERM",forward);
  try{
    const code=await new Promise((ok,fail)=>{
      child.once("error",fail);
      child.once("close",(status,signal)=>ok(status??(signal==="SIGINT"?130:1)));
    });
    process.exitCode=code;
  }finally{
    process.off("SIGINT",forward);
    process.off("SIGTERM",forward);
  }
}
main().catch(error=>{console.error(error instanceof Error?error.message:"Preview startup failed.");process.exitCode=1;});
