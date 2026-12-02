"use client";
import {useSyncExternalStore} from "react";
import {WORKSPACE_THEMES,readTheme,serverTheme,subscribeTheme,writeTheme,type WorkspaceTheme} from "@/lib/shared/workspace-theme";
const options:Record<WorkspaceTheme,{label:string;description:string;bg:string;panel:string;fg:string;accent?:string}>={
 studio:{label:"Studio",description:"Původní tmavě modrý motiv.",bg:"#070d17",panel:"#17253a",fg:"#f2f7fd"},
 oled:{label:"OLED",description:"Černé pozadí a neutrální tmavé panely.",bg:"#000000",panel:"#171719",fg:"#f3f5f7"},
 "light-preview":{label:"Světlý náhled",description:"Experimentální světlý dashboard. Grafy, navigace a ostatní stránky zůstávají tmavé.",bg:"#f3f6fa",panel:"#ffffff",fg:"#172335",accent:"#08734f"},
};
export function WorkspaceThemePicker(){
 const theme=useSyncExternalStore(subscribeTheme,readTheme,serverTheme);
 return <div>
   <div role="group" aria-label="Barevný motiv" className="grid gap-3 sm:grid-cols-3">
    {WORKSPACE_THEMES.map(value=>{const option=options[value];return <button key={value} type="button" aria-label={option.label} aria-pressed={theme===value}
      onClick={()=>writeTheme(value)} className="rounded-2xl border border-[var(--border-strong)] p-3 text-left aria-pressed:border-[var(--accent)]">
      <span aria-hidden="true" className="mb-3 block rounded-xl border border-[var(--border)] p-3" style={{background:option.bg,color:option.fg}}>
       <span className="block h-1.5 w-12 rounded-full" style={{background:option.accent??"#7be6bc"}}/>
       <span className="mt-3 grid grid-cols-2 gap-2">{[0,1].map(i=><span key={i} className="block rounded-lg p-2" style={{background:option.panel}}><span className="block h-1.5 w-8 rounded-full bg-current opacity-50"/><span className="mt-2 block h-3 w-12 max-w-full rounded" style={{background:option.accent??"#7be6bc"}}/></span>)}</span>
      </span>
      <span className="flex items-center justify-between gap-2 text-sm font-semibold">{option.label}{theme===value?<span className="text-xs text-[var(--accent)]">Aktivní</span>:null}</span>
      <span className="mt-1 block text-xs text-[var(--muted)]">{option.description}</span>
    </button>;})}
   </div>
   <p className="mt-3 text-xs leading-5 text-[var(--muted)]">Motiv se ukládá do tohoto prohlížeče. Nemění finanční výpočty, barvy poskytovatelů ani nastavení soukromí.</p>
 </div>;
}
