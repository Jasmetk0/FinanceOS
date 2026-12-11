"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { XRayConstituent } from "@/lib/xray/engine";
import { createIssuerRefreshGate, createIssuerWriteQueue } from "@/lib/xray/issuer-refresh-gate";
import { XRayIssuerDiagnostics } from "@/components/xray-issuer-diagnostics";
import {
  classifyIssuerDate, issuerKey, reconcileIssuerRowsIndependently, describeIssuerCoverage,
  type IssuerFundStatus,
} from "@/lib/xray/issuer-reliability";
import {
  buildIssuerCache, expireIssuerSnapshots, loadCachedIssuerSnapshots, storeCachedIssuerSnapshots, type SavedIssuerSnapshots,
} from "@/lib/xray/issuer-cache";

interface AutoResponse {
  rows: XRayConstituent[];
  funds: IssuerFundStatus[];
  unsupported: Array<{ isin:string|null; symbol:string; reason:string }>;
  ok:number;
  supportedTotal:number;
  refreshedAt:string;
  error?:string;
}
const stamp=(value?:string|null) => {
  if(!value)return "neuvedeno";
  const d=new Date(value);
  return Number.isFinite(d.valueOf())
    ? d.toLocaleString("cs-CZ",{dateStyle:"medium",timeStyle:"short"})
    : "neznámý čas";
};
const staleLabel=(asOf:string|null|undefined,nowMs:number) => {
  const health=classifyIssuerDate(asOf,nowMs);
  if(health.state==="fresh")return "Složení nedávné";
  if(health.state==="aging")return "Složení starší než 3 dny";
  if(health.state==="stale")return "Zastaralé složení";
  if(health.state==="future")return "Datum složení je v budoucnosti";
  return "Neznámé datum složení";
};

export function XRayAutoSync({
  onUpdate, refreshSignal,
}: {
  onUpdate: (rows:XRayConstituent[])=>void;
  refreshSignal?: { revision:number; force:boolean };
}) {
  const [status,setStatus]=useState<AutoResponse|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [retainedIsins,setRetainedIsins]=useState<string[]>([]);
  const [regressedIsins,setRegressedIsins]=useState<string[]>([]);
  const [showingSaved,setShowingSaved]=useState(false);
  const [visibleRows,setVisibleRows]=useState<XRayConstituent[]>([]);
  const [observedAt,setObservedAt]=useState(0);
  const rowsRef=useRef<XRayConstituent[]>([]);
  const loaded=useRef(false);
  const cacheRef=useRef<SavedIssuerSnapshots|null>(null);
  const [gate]=useState(createIssuerRefreshGate);
  const [writes]=useState(createIssuerWriteQueue);

  const expireCurrent=useCallback((now:number)=>{
    const current=cacheRef.current;
    if(!current)return;
    const next=expireIssuerSnapshots(current,now);
    if(next===current)return;
    cacheRef.current=next;
    rowsRef.current=next.rows;
    const surviving=new Set(next.rows.map(row=>issuerKey(row.fundIsin)));
    setVisibleRows(next.rows);
    setRetainedIsins(keys=>keys.filter(key=>surviving.has(key)));
    setRegressedIsins(keys=>keys.filter(key=>surviving.has(key)));
    setShowingSaved(saved=>saved&&next.rows.length>0);
    setStatus(value=>value?{...value,funds:next.funds,ok:next.funds.filter(f=>f.status==="ok").length}:value);
    onUpdate(next.rows);
  },[onUpdate]);

  const refresh=useCallback(async(force:boolean,parent?:AbortSignal)=>{
    if(parent?.aborted)return;
    const {signal,isCurrent}=gate.begin(parent);
    setLoading(true);
    setError("");
    try {
      if(!loaded.current){
        try {
          const saved=await loadCachedIssuerSnapshots();
          if(!isCurrent())return;
          loaded.current=true;
          if(saved) {
            cacheRef.current=saved;
            rowsRef.current=saved.rows;
            setVisibleRows(saved.rows);
            setObservedAt(Date.now());
            onUpdate(saved.rows);
            setRetainedIsins([...new Set(saved.rows.map(row=>issuerKey(row.fundIsin)).filter(Boolean))]);
            setRegressedIsins([]);
            setStatus({
              rows:[],
              funds:saved.funds,
              unsupported:[],
              ok:0,
              supportedTotal:saved.funds.length,
              refreshedAt:saved.savedAt,
            });
            setShowingSaved(true);
          }
        } catch {
          if(!isCurrent())return;
          loaded.current=true;
          // Malformed/blocked IndexedDB is not a reason to suppress online
          // issuer fetch. Never trust corrupt local backup data.
        }
      }
      const response=await fetch("/api/xray/auto"+(force?"?refresh=1":""),{
        method:"GET",credentials:"same-origin",cache:"no-store",signal,
      });
      const payload:unknown=await response.json();
      if(!payload||typeof payload!=="object")throw new Error("Neplatná odpověď API emitenta.");
      const value=payload as AutoResponse;
      if(!response.ok)throw new Error(value.error||"Načtení podkladů ETF selhalo.");
      if(!Array.isArray(value.rows)||!Array.isArray(value.funds)||
        !Array.isArray(value.unsupported)||typeof value.refreshedAt!=="string") {
        throw new Error("Neúplná odpověď automatické synchronizace ETF.");
      }
      if(!isCurrent())return;
      const now=Date.now();
      expireCurrent(now);
      const result=reconcileIssuerRowsIndependently(rowsRef.current,value.rows,value.funds);
      // Construct clocks BEFORE publishing any new composition. A malformed
      // timestamp cannot leave published rows detached from their expiry.
      let snapshot=buildIssuerCache(result.rows,result.funds,result.retainedIsins,cacheRef.current);
      snapshot=expireIssuerSnapshots(snapshot,now);
      cacheRef.current=snapshot;
      const surviving=new Set(snapshot.rows.map(row=>issuerKey(row.fundIsin)));
      rowsRef.current=snapshot.rows;
      setVisibleRows(snapshot.rows);
      setObservedAt(now);
      onUpdate(snapshot.rows);
      setRetainedIsins(result.retainedIsins.filter(key=>surviving.has(key)));
      setRegressedIsins(result.regressedIsins.filter(key=>surviving.has(key)));
      setShowingSaved(false);
      setStatus({...value,funds:snapshot.funds,ok:snapshot.funds.filter(f=>f.status==="ok").length});
      try {
        // Track clocks in memory even if IndexedDB is unavailable.
        await writes.enqueue(()=>storeCachedIssuerSnapshots(snapshot),isCurrent);
      } catch {
        // Current valid network snapshot is usable even if browser storage
        // was denied. The UI explains that cache is best-effort.
      }
    } catch(e) {
      if(!isCurrent())return;
      setError(e instanceof Error?e.message:String(e));
      const now=Date.now();
      expireCurrent(now);
      setObservedAt(now);
      // Retain the last known-good portfolio exposure (memory or IndexedDB).
      if(rowsRef.current.length)setShowingSaved(true);
    } finally {
      if(isCurrent())setLoading(false);
    }
  },[onUpdate,gate,writes,expireCurrent]);

  useEffect(()=>{
    const controller=new AbortController();
    void Promise.resolve().then(()=>refresh(Boolean(refreshSignal?.force),controller.signal));
    return ()=>{controller.abort();gate.cancel();};
  },[refresh,refreshSignal?.revision,refreshSignal?.force,gate]);

  // Recheck local expiry without network requests or IndexedDB writes.
  useEffect(()=>{
    const update=()=>{const now=Date.now();expireCurrent(now);setObservedAt(now);};
    const timer=window.setInterval(update,60_000);
    window.addEventListener("focus",update);
    return ()=>{window.clearInterval(timer);window.removeEventListener("focus",update);};
  },[expireCurrent]);
  const failures=status?.funds.filter(item=>item.status==="error")??[];
  const coverage=describeIssuerCoverage(status?.funds??[],visibleRows,retainedIsins,regressedIsins,showingSaved,observedAt);
  const issues=coverage.filter(row=>row.issue);
  const downloads=coverage.filter(row=>row.origin==="download").length;
  const cachedDownloads=coverage.filter(row=>row.origin==="server-cache").length;
  const fallbackCount=coverage.filter(row=>row.origin==="retained"||row.origin==="regressed").length;
  return (
    <section id="xray-auto-sync" className="finance-surface p-4 sm:p-5" aria-label="Automatické složení ETF a aktuálnost emitentů">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Automatický rozklad ETF</h2>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-[var(--muted)]">
            ETF jsou přiřazena podle ISIN z propojených účtů. FinanceOS automaticky načítá kompletní dostupné
            podklady přímo od emitentů; u EQQQ/EQAC i z označeného veřejného měsíčního archivu.
            CSV není povinné. Datum složení se může lišit od dnešního data i od ocenění.
          </p>
        </div>
        <button type="button" disabled={loading} onClick={()=>void refresh(true)}
          className="finance-action finance-action-primary">
          {loading?"Načítám emitenty…":"↻ Znovu stáhnout složení ETF"}
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-[var(--muted)]">
        <span>{loading?"Ověřuji zdroje…":status?
          downloads+" z "+status.supportedTotal+" zdrojů nově staženo":
          "Zatím bez automatického rozkladu"}</span>
        {status&&cachedDownloads>0?<span>Serverová cache: {cachedDownloads}</span>:null}
        {status&&fallbackCount>0?<span>Zachované podklady: {fallbackCount}</span>:null}
        {status?<span>Bez automatického zdroje: {status.unsupported.length}</span>:null}
        {status?<span>Poslední kontrola: {stamp(status.refreshedAt)}</span>:null}
      </div>

      {(error||failures.length>0||retainedIsins.length>0||showingSaved)?(
        <p role="status" aria-live="polite"
          className="mt-3 rounded-xl border border-[var(--warning)]/30 bg-[var(--warning)]/[.05] p-3 text-xs leading-5 text-[var(--warning)]">
          {error?"Zdroj se nepodařilo obnovit: "+error+". ":""}
          {failures.length?failures.length+" emitentů ohlásilo chybu. ":""}
          {retainedIsins.length?
            "Používám poslední ověřené složení "+retainedIsins.length+
            " ETF ze zálohy; NEJDE o nově ověřený stav emitenta. ":""}
          {regressedIsins.length?
            "U "+regressedIsins.length+" ETF emitent vrátil STARŠÍ datum podkladů; novější ověřené složení jsem zachoval. ":""}
          {showingSaved?"Poslední úspěšné podklady jsou zachované lokálně. ":""}
          {(!error&&!failures.length&&!retainedIsins.length&&showingSaved)?
            "Zkouším ověřit jejich aktuálnost.":""}
        </p>
      ):null}
      {issues.length>0?<p className="mt-2 text-[11px] text-[var(--warning)]">
        {issues.length} zdrojů používá cache či zálohu, má starší data nebo nemá ověřené podklady. Detailní datum je níže.
      </p>:null}

      {status?.funds.length?<details className="mt-3 text-xs text-[var(--muted)]" open={false}>
        <summary className="w-fit cursor-pointer font-semibold text-[var(--accent)]">
          Stav a přesná data zdrojů ETF ({status.funds.length})
        </summary>
        <div className="mt-2 space-y-2">
          {coverage.map(({fund:f,asOf,source,sourceUrl,sourceKind,count,origin,issue})=>{
            const fallback=origin==="retained"||origin==="regressed";
            const regressed=origin==="regressed";
            const label=regressed?"Nově stažená data starší než záloha · ":
              fallback?"Záložní data · ":origin==="server-cache"?"Serverová cache · ":
              origin==="download"?"Zdroj funkční · ":"Bez použitelných podkladů · ";
            return <div key={f.isin} data-issuer-coverage={f.isin} className="rounded-xl border border-[var(--border)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{f.symbol} · {f.isin}
                  {f.identityOnly?" · identita, NE investice":""}
                </strong>
                <span className={issue?"text-[var(--warning)]":"text-[var(--accent)]"}>
                  {label}
                  {staleLabel(asOf,observedAt)}
                </span>
              </div>
              <p className="mt-1">Složení k: <strong data-issuer-used-date>{asOf??"neuvedeno"}</strong>
                {" · "}Počet použitých podkladů: {count}
              </p>
              {source?<p className="mt-1">Použitý zdroj: {source}</p>:null}
              <p className="mt-1">Poslední evidované stažení: {stamp(f.fetchedAt)}
                {" · "}Datum složení v odpovědi: {f.asOf??"neuvedeno"}
                {" · "}Stav odpovědi: {f.status==="ok"?"úspěch":f.status==="unsupported"?"nepodporováno":"chyba"}
              </p>
              {f.identityOnly?<p className="mt-1 text-[11px]">
                Nezávislý identifikační slovník pro akcie Vanguardu · nepřidává žádnou hodnotu ani držbu SPYI.
                {typeof f.bridgePairs==="number"?" Ověřené vazby SEDOL ↔ ISIN: "+f.bridgePairs.toLocaleString("cs-CZ")+".":""}
              </p>:null}
              {f.error?<p className="mt-1 text-[var(--warning)]">{f.error}</p>:null}
              {sourceUrl?.startsWith("https://")?<a href={sourceUrl} rel="noreferrer" target="_blank"
                className="mt-1 inline-block text-[var(--accent)] underline">
                {sourceKind==="proxy-model"?
                  "Odhad LYMS podle iShares CNDX · NE oficiální podklady LYMS ↗":
                  sourceKind==="third-party-archive"||sourceUrl.startsWith("https://rebalix.com/")?
                  "Veřejný archiv · NE přímý zdroj emitenta ↗":"Oficiální zdroj ↗"}
                {fallback?" (zdroj zachovaného složení)":""}
              </a>:null}
            </div>;
          })}
        </div>
      </details>:null}
      {status?.unsupported.length?<details className="mt-2 text-xs text-[var(--muted)]">
        <summary className="w-fit cursor-pointer font-semibold">
          ETF bez automatického zdroje ({status.unsupported.length})
        </summary>
        <div className="mt-2 space-y-1">
          {status.unsupported.map((f,i)=><p key={f.isin??f.symbol+"-"+i}>
            {f.symbol} ({f.isin??"bez ISIN"}) · {f.reason}
          </p>)}
        </div>
      </details>:null}
      <XRayIssuerDiagnostics />
      <p className="mt-3 text-[11px] leading-5 text-[var(--muted)]">
        Podporované zdroje: Vanguard VWCE / VWRA / VWRP a VALL / VGLA / VALU, State Street SPYI / IMIE / IMID,
        vybrané fondy iShares a archiv Invesco EQQQ / EQAC (Rebalix, nikoliv přímý feed emitenta).
        Aktuálnost se posuzuje podle skutečně použitých podkladů a průběžně přepočítá, nikoli podle posledního pokusu o stažení. Stav odpovědi a stav použitého složení jsou oddělené.
        Automatické podklady vyprší po 60 dnech od posledního ověřeného stažení každého fondu zvlášť, i během otevřené relace. Vypršelý rozklad se přestane započítávat, dokud není obnoven.
        U Vanguard ETF se SPYI může stáhnout i jen jako referenční slovník SEDOL ↔ ISIN,
        bez fiktivního vlastnictví SPYI. Neúplné či chybné zdroje se nepovažují za živé.
      </p>
    </section>
  );
}
