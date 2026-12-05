import {buildFinancialKnowledge,type FinancialKnowledgeFact} from "./ai-metric-grounding.ts";
import type {LocalFinding} from "./local-analysis.ts";

export const METRIC_SELECTION_MARKER="metric-selection-v1" as const;
export type MetricSelection={summary:typeof METRIC_SELECTION_MARKER;evidenceIds:string[]};
type Knowledge=ReturnType<typeof buildFinancialKnowledge>;
export type RenderedMetricSelection={schema:"financeos-rendered-metric-selection-v1";facts:FinancialKnowledgeFact[];evidence:LocalFinding[];semanticVerified:false;partial:true};
const invalid=()=>{throw new RangeError("Invalid metric selection");};
/** Model outputs contain only a fixed protocol marker and scoped metric IDs.
 * Never trust values, prose, status, units or finding IDs from the model. */
export function parseMetricSelection(raw:unknown,allowedIds:readonly string[]):MetricSelection{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return invalid();
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==2||r.summary!==METRIC_SELECTION_MARKER||!Array.isArray(r.evidenceIds)||
    r.evidenceIds.length<1||r.evidenceIds.length>8||new Set(allowedIds).size!==allowedIds.length||
    new Set(r.evidenceIds).size!==r.evidenceIds.length||
    !r.evidenceIds.every(id=>typeof id==="string"&&allowedIds.includes(id)))return invalid();
 return {summary:METRIC_SELECTION_MARKER,evidenceIds:[...r.evidenceIds]};
}
/** For a future separately approved selection protocol; currently used only
 * in offline development. Rebuild values from the original scoped findings. */
export function renderMetricSelection(raw:unknown,evidence:readonly LocalFinding[],allowedIds?:readonly string[]):RenderedMetricSelection{
 if(!evidence.length||new Set(evidence.map(f=>f.id)).size!==evidence.length)return invalid();
 const knowledge:Knowledge=buildFinancialKnowledge(evidence);
 const known=knowledge.facts.map(f=>f.id);
 const scope=allowedIds??known;
 if(!scope.every(id=>known.includes(id)))return invalid();
 const selected=parseMetricSelection(raw,scope);
 const ids=new Set(selected.evidenceIds);
 const facts=knowledge.facts.filter(f=>ids.has(f.id));
 if(facts.length!==ids.size)return invalid();
 const findingIds=new Set(facts.map(f=>f.findingId));
 return {schema:"financeos-rendered-metric-selection-v1",facts,
   evidence:evidence.filter(f=>findingIds.has(f.id)).map(f=>({id:f.id,title:f.title,status:f.status,detail:f.detail})),
   semanticVerified:false,partial:true};
}
