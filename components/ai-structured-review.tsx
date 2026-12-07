"use client";
import {buildStructuredQuery} from "@/lib/shared/ai-structured-query";
import {buildStructuredAnswerPreview} from "@/lib/shared/ai-structured-answer";
import type {LocalAnalysisQuestion} from "@/lib/shared/local-analysis";

export const STRUCTURED_TOPICS:readonly LocalAnalysisQuestion[]=["budget","portfolio","position","goal"];
export const manualRoute=(topic:LocalAnalysisQuestion)=>({summary:"intent-routing-v1",evidenceIds:[topic]});
type Draft=ReturnType<typeof buildStructuredQuery>;
export type StructuredAnswer=ReturnType<typeof buildStructuredAnswerPreview>;
const blockers:Record<string,string>={
 "ambiguous-alternative":"Vyber jeden požadovaný ukazatel; alternativy nejsou jednoznačné.",
 "cross-scope-metrics":"Dotaz obsahuje ukazatele z více oblastí. Rozděl jej na samostatné otázky.",
 "question-ticker-conflict":"Ticker v otázce neodpovídá potvrzenému tickeru, nebo je uvedeno více tickerů.",
 "unsupported-action":"Tento režim pouze zobrazuje evidované údaje. Změny dat, obchody, předpovědi a záruky nejsou podporovány.",
 "route-clarify":"Upřesni analytické téma.","route-unsupported":"Téma není podporováno.",
 "unresolved-constraint":"Upřesni požadované a vyloučené ukazatele.","unresolved-period":"Upřesni časové období.",
 "period-unverified":"Je nutné porovnat období s evidovanými měsíci.","unresolved-unit":"Upřesni jednotky; převody nejsou podporovány.",
 "unit-mismatch":"Požadované jednotky neodpovídají výběru.","missing-metric":"Nebyl rozpoznán konkrétní ukazatel.",
 "manual-prerequisite":"Doplň ručně přesný ticker.","report-missing":"Podklad není dostupný.",
 "catalog-unsupported":"Téma nemá podporované strukturované ukazatele.","ticker-unconfirmed":"Ticker nebyl potvrzen.",
 "ticker-mismatch":"Ticker podkladu neodpovídá zvolenému tickeru.","period-not-verified":"Podklad neodpovídá přesně požadovanému uzavřenému období.",
 "metric-unavailable":"Některé ukazatele nejsou doloženy.","metric-unknown":"Dostupnost některých ukazatelů nelze určit."
};
const unitLabel=(unit:string)=>unit==="CZK"?"Kč":unit==="percent"?"%":unit==="quantity"?"ks":unit;
export function StructuredQueryReview({draft,busy,disabled,tickerConflict,onRead}:{draft:Draft|null;busy:boolean;disabled:boolean;tickerConflict:boolean;onRead:()=>void}){
 return <details data-ai-structured-query className="space-y-2 rounded-xl border border-[var(--border)] p-3">
   <summary className="cursor-pointer text-sm font-semibold">FinanceOS Intelligence – strukturovaná odpověď (experiment)</summary>
   <p className="text-xs text-[var(--muted)]">Používá ručně zvolené téma, případně téma výslovně přijaté z místního klasifikátoru. Návrh nečte finanční údaje. Podporuje rozpočet, portfolio, pozici a cíl. Rozpoznání jazyka je omezené; nejde o ověření významu dotazu.</p>
   {draft?<div data-ai-structured-draft className="space-y-2 text-xs">
     <p className="font-semibold">Navržené ukazatele</p>
     {draft.metricCandidates.length?<ul className="list-disc pl-5">{draft.metricCandidates.map(m=><li key={m.id} data-ai-structured-candidate={m.id}>{m.label} ({unitLabel(m.unit)})</li>)}</ul>:<p>Bez jednoznačného výběru.</p>}
     {draft.parameters.period.range?<p>Období: {draft.parameters.period.range.from} – před {draft.parameters.period.range.until} (UTC měsíce).</p>:null}
     {draft.parameters.units.requested.length?<p>Jednotky: {draft.parameters.units.requested.map(unitLabel).join(", ")}</p>:null}
     {draft.constraint?.excluded.length?<p>Vyloučené ukazatele: {draft.metricCatalog.filter(m=>draft.constraint?.excluded.includes(m.id)).map(m=>m.label).join(", ")}</p>:null}
     {draft.notes.includes("other-topic-hints")?<p className="text-[var(--warning)]">Dotaz obsahuje i signály jiných témat. Rozsah nebude automaticky rozšířen.</p>:null}
     {draft.blockers.map(b=><p key={b} className="text-[var(--warning)]">{blockers[b]??b}</p>)}
   </div>:<p className="text-xs">Zadej platnou otázku a podporované téma.</p>}
   {tickerConflict?<p className="text-xs text-[var(--warning)]">{blockers["question-ticker-conflict"]}</p>:null}
   <button type="button" className="finance-action" disabled={disabled||busy||draft?.status!=="review"} onClick={onRead}>{busy?"Načítám podklad…":"Načíst podklad pro strukturovanou odpověď"}</button>
   <p className="text-xs text-[var(--muted)]">Tlačítko načte pouze existující podklad zvoleného tématu. Nezmění časový rozsah, neposílá otázku jazykovému modelu a neukládá výsledek do historie.</p>
 </details>;
}
export function StructuredAnswerReview({answer,onDiscard}:{answer:StructuredAnswer;onDiscard:()=>void}){
 const title=answer.status==="values-review"?"Evidované hodnoty ke kontrole":answer.status==="partial-review"?"Částečná odpověď":answer.status==="no-values"?"Žádná doložená hodnota":"Odpověď nelze bezpečně sestavit";
 return <section data-ai-structured-answer aria-label="Strukturovaná odpověď" className="space-y-3 rounded-xl border border-[var(--border)] p-3">
   <p className="font-semibold">{title}</p>
   <p className="text-xs text-[var(--muted)]">Bez jazykového modelu. Pravost, úplnost podkladů ani správnost porozumění otázce nejsou nezávisle ověřeny.</p>
   {answer.assessment.period.recordedMonths.length?<p className="text-xs">Evidované měsíce: {answer.assessment.period.recordedMonths.join(", ")}.</p>:null}
   {[...new Set([...answer.assessment.planBlockers,...answer.assessment.blockers])].map(b=><p key={b} className="text-xs text-[var(--warning)]">{blockers[b]??b}</p>)}
   <dl className="grid gap-2 sm:grid-cols-2">{answer.rows.map(r=><div key={r.id} data-ai-structured-metric={r.id} className="rounded-lg border border-[var(--border)] p-2 text-xs">
     <dt>{r.label}</dt>
     <dd data-ai-structured-value className="break-all text-lg font-semibold">{r.value!==null?r.value.replace(".",",")+" "+unitLabel(r.unit):r.state==="withheld"?"Zadrženo":r.state==="unavailable"?"Nedoloženo":"Neznámé"}</dd>
     <dd>{r.explanation}</dd>
     <dd className="text-[var(--muted)]">Zdroj: {r.findingId}{r.origin?" · "+(r.origin==="declared"?"deklarováno":r.origin==="calculated"?"odvozeno":"evidováno"):""}</dd>
   </div>)}</dl>
   {answer.caveats.map(c=><p key={c} className="text-xs text-[var(--muted)]">{c}</p>)}
   <button type="button" className="finance-action" onClick={onDiscard}>Zahodit strukturovanou odpověď</button>
 </section>;
}
