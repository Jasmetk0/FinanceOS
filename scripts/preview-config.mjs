import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

export function parsePreviewArgs(args) {
  if(args.length===1 && ["--help","-h"].includes(args[0])) return {help:true};
  if(args.length===0) return {port:3001};
  if(args.length!==2 || args[0]!=="--port" || !/^\d{1,5}$/.test(args[1]))
    throw new Error("Usage: node scripts/preview.mjs [--port 3001]");
  const port=Number(args[1]);
  if(port<1024 || port>65535 || port===3000)
    throw new Error("Preview port must be 1024–65535 and must not be 3000.");
  return {port};
}

// Never accept a data-directory override from the caller or reuse the normal
// profile. Each invocation gets its own fresh directory.
export function createPreviewEnvironment(parentEnv=process.env) {
  const dataDir=mkdtempSync(join(tmpdir(),"financeos-preview-"));
  return {
    dataDir,
    env:{...parentEnv,FINANCEOS_DATA_DIR:dataDir,FINANCEOS_PREVIEW:"1",FINANCEOS_EXTERNAL_PRICE_FETCH:"off",NEXT_TELEMETRY_DISABLED:"1"},
  };
}
