import type {LocalFinding} from "./local-analysis.ts";

export const EVIDENCE_FALLBACK_SCHEMA="financeos-evidence-fallback-v1" as const;
export type EvidenceFallbackReason="number-grounding"|"metric-grounding"|"availability-grounding";
const validReason=(reason:unknown):reason is EvidenceFallbackReason=>reason==="number-grounding"||reason==="metric-grounding"||reason==="availability-grounding";
const messages:Record<EvidenceFallbackReason,string>={
 "availability-grounding":"Modelová odpověď nesprávně označila finanční údaj za doložený nebo nedoložený.",
 "number-grounding":"Modelová odpověď obsahovala nepodloženou finanční hodnotu nebo nepodporovaný číselný zápis.",
 "metric-grounding":"Modelová odpověď přiřadila hodnotu nesprávnému nebo nedoloženému ukazateli.",
};
export type EvidenceFallback={schema:typeof EVIDENCE_FALLBACK_SCHEMA;reason:EvidenceFallbackReason;error:string;evidence:LocalFinding[];receivedAt:string;modelOutputAccepted:false};
/** Only the approved deterministic snapshot, never generated text, user
 * question, history, profile or a new interpretation. */
export function buildEvidenceFallback(reason:EvidenceFallbackReason,evidence:readonly LocalFinding[],receivedAt:string):EvidenceFallback{
 if(!validReason(reason)||!Number.isFinite(Date.parse(receivedAt))||new Date(receivedAt).toISOString()!==receivedAt||
    !evidence.length||evidence.length>16||new Set(evidence.map(e=>e.id)).size!==evidence.length)throw Error("Invalid fallback scope");
 return {schema:EVIDENCE_FALLBACK_SCHEMA,reason,error:messages[reason],
   evidence:evidence.map(e=>({id:e.id,title:e.title,status:e.status,detail:e.detail})),receivedAt,modelOutputAccepted:false};
}
/** A 422 alone does not establish a valid snapshot. Compare every finding
 * and its timestamp against the already approved client-side handoff. */
export function parseEvidenceFallback(raw:unknown,evidence:readonly LocalFinding[],receivedAt:string):EvidenceFallback{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Invalid fallback");
 const r=raw as Record<string,unknown>;
 if(!validReason(r.reason))throw Error("Invalid fallback reason");
 const expected=buildEvidenceFallback(r.reason,evidence,receivedAt);
 if(Object.keys(r).length!==6||r.schema!==expected.schema||r.error!==expected.error||r.receivedAt!==expected.receivedAt||r.modelOutputAccepted!==false||
    !Array.isArray(r.evidence)||r.evidence.length!==expected.evidence.length)throw Error("Invalid fallback snapshot");
 for(const [i,row] of r.evidence.entries()){
   if(!row||typeof row!=="object"||Array.isArray(row)||Object.keys(row).length!==4)throw Error("Invalid fallback finding");
   const e=expected.evidence[i];
   if(row.id!==e.id||row.title!==e.title||row.status!==e.status||row.detail!==e.detail)throw Error("Fallback snapshot mismatch");
 }
 return expected;
}
