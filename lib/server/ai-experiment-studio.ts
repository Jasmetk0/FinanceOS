import {compareModelCandidates} from "./ai-model-selection.ts";
import {MAX_STUDIO_BYTES} from "./ai-evaluation-studio.ts";
export const MAX_EXPERIMENT_STUDIO_BYTES=4*1024*1024;
/** Read-only batch comparison. No inference, file paths or account data.
 * The current evaluation suite and review identities are checked by selection. */
export function compareExperimentStudio(raw:unknown){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Invalid comparison");
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==1||!Object.hasOwn(r,"bundles")||!Array.isArray(r.bundles)||r.bundles.length<4||r.bundles.length>30)throw Error("Invalid comparison batch");
 if(r.bundles.some(b=>Buffer.byteLength(JSON.stringify(b)??"","utf8")>MAX_STUDIO_BYTES))throw Error("Bundle too large");
 if(Buffer.byteLength(JSON.stringify(r),"utf8")>MAX_EXPERIMENT_STUDIO_BYTES)throw Error("Batch too large");
 return compareModelCandidates(r.bundles);
}
