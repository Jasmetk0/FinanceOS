"use client";

import type {ReactNode} from "react";

const sections=[
 ["analysis-summary","Analytický přehled"],
 ["analysis-cashflow","Cash flow"],
 ["analysis-trades","Nákupy a prodeje"],
 ["analysis-capital","Vklady a výběry"],
 ["analysis-concentration","Historická koncentrace"],
] as const;

/** Keep the native anchor behavior, including the URL fragment. Open the
 * destination even when the same fragment is selected again. */
export function AnalysisNavigation(){
 return <nav aria-label="Rychlé sekce finančních analýz" className="mt-5 flex flex-wrap gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--background)]/95 p-2 backdrop-blur-xl lg:sticky lg:top-[74px] lg:z-20">
  {sections.map(([id,label])=><a key={id} href={"#"+id} onClick={event=>{
   if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   const details=document.getElementById(id);
   if(details instanceof HTMLDetailsElement)details.open=true;
  }} className="rounded-lg px-3 py-2 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--accent)]/[.09] hover:text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]">{label}</a>)}
 </nav>;
}

/** Native disclosure preserves mounted children and their React state.
 * All sections start expanded; no data or preferences are persisted. */
export function AnalysisDisclosure({id,title,children}:{id:string;title:string;children:ReactNode}){
 return <details id={id} open className="group mt-4 min-w-0 scroll-mt-24 rounded-xl border border-[var(--border)] lg:scroll-mt-36">
  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--accent)] [&::-webkit-details-marker]:hidden">
   <span>{title}</span>
   <span aria-hidden="true" className="flex shrink-0 items-center gap-2 text-xs font-normal text-[var(--muted)]">
    <span className="group-open:hidden">Rozbalit</span><span className="hidden group-open:inline">Sbalit</span>
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" className="group-open:rotate-180"><path d="m4 6 4 4 4-4"/></svg>
   </span>
  </summary>
  <div className="min-w-0 px-2 pb-2 sm:px-3 sm:pb-3">{children}</div>
 </details>;
}
