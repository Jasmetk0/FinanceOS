import {writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {buildPreviewDemo} from "./preview-demo-fixture.mjs";

try{
 const args=process.argv.slice(2);
 if(args.length>1||args[0]?.startsWith("-"))throw Error("Usage: node scripts/preview-demo.mjs [demo.json]");
 const path=resolve(args[0]??"financeos-preview-demo.json");
 await writeFile(path,JSON.stringify(buildPreviewDemo(),null,2)+"\n",{flag:"wx",mode:0o600});
 console.log("Created synthetic backup: "+path);
 console.log("Import ONLY into a fresh FinanceOS Preview profile. No database was changed.");
}catch(error){console.error(error instanceof Error?error.message:"Demo export failed.");process.exitCode=1;}
