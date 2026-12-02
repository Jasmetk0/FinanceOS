"use client";

import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  DASHBOARD_PANELS, parseDashboardLayout, normalizeDashboardLayout, moveDashboardPanel,
  toggleDashboardPanel, subscribeDashboardLayout, readDashboardLayout, serverDashboardLayout,
  saveDashboardLayout, type DashboardPanelId,
} from "@/lib/shared/dashboard-layout";

const labels: Record<DashboardPanelId,string> = {
  history:"Vývoj portfolia",accounts:"Účty",allocation:"Rozložení portfolia",activity:"Poslední aktivita",
};

export function DashboardWorkspace(panels: Record<DashboardPanelId,ReactNode>) {
  const raw=useSyncExternalStore(subscribeDashboardLayout,readDashboardLayout,serverDashboardLayout);
  const layout=useMemo(()=>parseDashboardLayout(raw),[raw]);
  const [editing,setEditing]=useState(false);
  const visible=layout.order.filter(id=>!layout.hidden.includes(id));
  const original=layout.columns===2&&layout.hidden.length===0&&layout.order.every((id,i)=>id===DASHBOARD_PANELS[i]);
  return (
    <section className="mt-4 min-w-0" aria-label="Přizpůsobitelné panely dashboardu">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-[var(--muted)]">{visible.length} ze {DASHBOARD_PANELS.length} panelů</p>
        <button type="button" aria-expanded={editing} aria-controls="dashboard-layout-controls"
          onClick={()=>setEditing(value=>!value)}
          className="finance-action inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-xs font-semibold">
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M11 10v10"/></svg>
          {editing?"Dokončit úpravy":"Přizpůsobit přehled"}
        </button>
      </div>
      {editing?<div id="dashboard-layout-controls" className="mb-4 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold">Rozložení panelů</p>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Počet sloupců na široké obrazovce">
            {([2,3] as const).map(columns=><button type="button" key={columns}
              aria-pressed={layout.columns===columns} onClick={()=>saveDashboardLayout({...layout,columns})}
              className="min-h-10 rounded-lg border border-[var(--border)] px-3 text-xs aria-pressed:border-[var(--accent)] aria-pressed:text-[var(--accent)]">{columns} sloupce</button>)}
          </div>
        </div>
        <p className="mt-2 text-xs leading-5 text-[var(--muted)]">Změny se ukládají jen v tomto prohlížeči. Hlavní ukazatele a upozornění zůstávají vždy viditelné.</p>
        <div className="mt-3 divide-y divide-[var(--border)]">
          {layout.order.map((id,index)=><div key={id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2">
            <label className="flex min-w-0 items-center gap-2 text-sm"><input type="checkbox" checked={!layout.hidden.includes(id)}
              onChange={()=>saveDashboardLayout(toggleDashboardPanel(layout,id))}/>{labels[id]}</label>
            <div className="flex gap-1">
              <button type="button" disabled={index===0} aria-label={"Posunout nahoru: "+labels[id]}
                onClick={()=>saveDashboardLayout(moveDashboardPanel(layout,id,-1))}
                className="h-10 w-10 rounded-lg border border-[var(--border)] disabled:opacity-30">↑</button>
              <button type="button" disabled={index===layout.order.length-1} aria-label={"Posunout dolů: "+labels[id]}
                onClick={()=>saveDashboardLayout(moveDashboardPanel(layout,id,1))}
                className="h-10 w-10 rounded-lg border border-[var(--border)] disabled:opacity-30">↓</button>
            </div>
          </div>)}
        </div>
        <button type="button" onClick={()=>saveDashboardLayout(normalizeDashboardLayout(null))}
          className="mt-3 min-h-10 rounded-lg border border-[var(--border)] px-3 text-xs font-semibold">Obnovit výchozí rozložení</button>
      </div>:null}
      {!visible.length?<div className="rounded-2xl border border-dashed border-[var(--border)] p-5 text-sm text-[var(--muted)]">
        Všechny volitelné panely jsou skryté. <button type="button" className="min-h-10 font-semibold text-[var(--accent)] underline"
          onClick={()=>saveDashboardLayout(normalizeDashboardLayout(null))}>Obnovit panely</button>
      </div>:(
        <div data-dashboard-columns={layout.columns} className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-12">
          {visible.map(id=>{
            // Keep a single keyed grid so moving or resizing a visible panel
            // never remounts its interactive chart. Hidden panels unmount.
            const span=visible.length===1?"xl:col-span-12":original
              ? id==="history"?"xl:col-span-8":id==="accounts"?"xl:col-span-4":"xl:col-span-6"
              :layout.columns===3
                ? id==="history"?"xl:col-span-12 2xl:col-span-8":"xl:col-span-6 2xl:col-span-4"
                :id==="history"?"xl:col-span-12":"xl:col-span-6";
            return <div key={id} data-dashboard-panel={id} className={"min-w-0 "+span}>{panels[id]}</div>;
          })}
        </div>
      )}
    </section>
  );
}
