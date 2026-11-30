import { resolve } from "node:path";
import { PROFILES } from "./benchmark-stats.mjs";
export function parseBenchmarkArgs(argv) {
  const args=[...argv];
  let names=["small","large"], samples=7, reportPath, asOf=null, browserDir=null, workspaceCheck=false;
  while(args.length){
    const flag=args.shift();
    if(flag==="--workspace-check"){workspaceCheck=true;continue;}
    const value=args.shift();
    if(flag==="--profile" && Object.hasOwn(PROFILES,value))names=[value];
    else if(flag==="--samples" && /^\d+$/.test(value||"") && +value>=3 && +value<=30)samples=+value;
    else if(flag==="--report" && value)reportPath=resolve(value);
    else if(flag==="--as-of" && /^\d{4}-\d{2}-\d{2}$/.test(value||""))asOf=value;
    else if(flag==="--browser-dir" && value)browserDir=resolve(value);
    else throw Error("Invalid benchmark argument: "+flag);
  }
  if(workspaceCheck&&!browserDir)throw Error("Workspace check requires browser benchmark");
  if(browserDir&&!asOf)throw Error("Browser benchmark requires fresh fixture");
  return {names,samples,reportPath,asOf,browserDir,workspaceCheck};
}
