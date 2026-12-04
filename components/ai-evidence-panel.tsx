import Link from "next/link";
import {presentEvidence,type EvidenceKind} from "@/lib/shared/ai-response-presentation";
import type {LocalFinding} from "@/lib/shared/local-analysis";
const kinds:Record<EvidenceKind,string>={recorded:"Evidence / souhrn",declared:"Uložený cíl / odvození",calculated:"Hypotetický výpočet"};
export function AiEvidencePanel({evidence,stage,receivedAt}:{evidence:readonly LocalFinding[];stage:"prepared"|"history"|"direct";receivedAt?:string}){
 const {rows,counts}=presentEvidence(evidence);
 return <section data-ai-evidence-panel data-stage={stage} className="space-y-2 rounded-xl border border-[var(--border)] p-3" aria-label="Zdrojová zjištění">
   <h3 className="text-sm font-semibold">Zdrojová zjištění ({rows.length})</h3>
   <p className="text-xs text-[var(--muted)]">{stage==="prepared"?"Připravené podklady před souhlasem s předáním modelu.":stage==="history"?"Historický podklad odpovědi, nikoli nové ocenění.":"Schválené podklady odpovědi."} Identifikátory zdrojů neověřují pravdivost modelové interpretace.</p>
   {receivedAt?<p className="break-all text-xs text-[var(--muted)]">Přijato UTC: {receivedAt}</p>:null}
   <dl className="grid grid-cols-3 gap-2 text-xs">
     <div><dt className="text-[var(--muted)]">Bez výhrady v podkladu</dt><dd data-ai-evidence-count="observed" className="text-lg font-semibold">{counts.observed}</dd></div>
     <div><dt className="text-[var(--muted)]">Pozornost</dt><dd data-ai-evidence-count="attention" className="text-lg font-semibold">{counts.attention}</dd></div>
     <div><dt className="text-[var(--muted)]">Nedoloženo</dt><dd data-ai-evidence-count="unavailable" className="text-lg font-semibold">{counts.unavailable}</dd></div>
   </dl>
   <p className="text-xs text-[var(--muted)]">Počty vyjadřují stav zjištění, nikoli skóre spolehlivosti nebo úplnost finančních dat.</p>
   {rows.map(({index,finding,kind,statusLabel,source,nextStep})=><details key={finding.id} data-model-evidence={finding.id} data-evidence-kind={kind} data-evidence-status={finding.status} className="rounded-lg border border-[var(--border)] p-2 text-xs" open={stage==="direct"||finding.status!=="observed"}>
     <summary className="cursor-pointer break-words"><span className="font-semibold">{index}. {finding.title}</span><span className="block text-[var(--muted)]">{kinds[kind]} · {statusLabel}</span></summary>
     <p className="mt-2 whitespace-pre-wrap break-words">{finding.detail}</p>
     {nextStep?<p className="mt-2 text-[var(--muted)]">{nextStep}</p>:null}
     {source?<Link href={source.href} prefetch={false} className="mt-2 inline-block underline">Otevřít: {source.label}</Link>:null}
   </details>)}
 </section>;
}
