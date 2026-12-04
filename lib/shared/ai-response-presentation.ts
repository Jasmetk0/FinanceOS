import {localEvidenceSource,type LocalFinding} from "./local-analysis.ts";
export type EvidenceKind="recorded"|"declared"|"calculated";
const calculated=new Set(["simulation-capital","simulation-income","goal-projection","goal-contribution"]);
const declared=new Set(["goal-horizon","goal-capital"]);
/** Classify the source, not the truth of a model claim. A declared goal
 * can contain arithmetic; calculated scenarios can contain saved goal inputs. */
export function presentEvidence(evidence:readonly LocalFinding[]){
 const rows=evidence.map((finding,index)=>{
   const source=localEvidenceSource(finding.id);
   const kind:EvidenceKind=calculated.has(finding.id)?"calculated":declared.has(finding.id)?"declared":"recorded";
   const statusLabel=finding.status==="unavailable"?"Nedoloženo":finding.status==="attention"?"Vyžaduje pozornost":kind==="calculated"?"Vypočteno":kind==="declared"?"Deklarováno / odvozeno":"Evidováno";
   const nextStep=source?(finding.status==="unavailable"?source.unavailable:finding.status==="attention"?source.attention:null):null;
   return {index:index+1,finding,kind,statusLabel,source:source?{href:source.href,label:source.label}:null,nextStep};
 });
 const counts={observed:0,attention:0,unavailable:0};
 for(const row of rows)counts[row.finding.status]++;
 return {rows,counts};
}
