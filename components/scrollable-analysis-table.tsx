import type {ReactNode} from "react";

/** Native scrolling, preserving semantic table and keyboard access. */
export function ScrollableAnalysisTable({label,children}:{label:string;children:ReactNode}){
 return <div className="min-w-0 space-y-1">
  <p className="finance-scroll-hint lg:hidden">Pokud tabulka přesahuje šířku, posuň ji vodorovně.</p>
  <div role="region" aria-label={label} tabIndex={0} className="finance-scrollbar max-w-full overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
   {children}
  </div>
 </div>;
}
