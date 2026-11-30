"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { HOLDING_COLUMNS, parseHoldingColumns, readHoldingColumns, serverHoldingColumns, subscribeHoldingColumns, saveHoldingColumns, type HoldingColumn } from "@/lib/shared/holding-columns";
import { groupHoldings, sliceHoldingGroups, type HoldingGroupMode } from "@/lib/shared/holding-groups";
import {parseHoldingViews,readHoldingViews,serverHoldingViews,subscribeHoldingViews,saveHoldingViews,upsertHoldingView,viewKey,MAX_VIEWS,type HoldingView} from "@/lib/shared/holding-views";
import type { getDashboardData } from "@/lib/server/analytics";
import { providerColor, providerLabel } from "@/lib/provider-visuals";

type Holding = ReturnType<typeof getDashboardData>["holdings"][number];
type Sort = "value-desc" | "value-asc" | "pnl-desc" | "pnl-asc" | "name" | "name-desc";
type Performance = "all" | "positive" | "negative" | "unknown";
type Display = "table" | "cards";

const PAGE_SIZE = 30;

function positionHref(holding: Holding) {
  const base = "/investments/" + encodeURIComponent(holding.symbol);
  const exact = base + "?asset=" + encodeURIComponent(holding.assetId);
  return ["stock", "etf", "crypto"].includes(holding.assetClass)
    ? exact + "#price-chart"
    : exact;
}

function money(value: number | null) {
  return value === null || !Number.isFinite(value)
    ? "—"
    : value.toLocaleString("cs-CZ", { maximumFractionDigits: 0 }) + " Kč";
}

function pnlLabel(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "—";
  return (value > 0 ? "+" : "") + money(value);
}

function pnlColor(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "text-[var(--muted)]";
  return value > 0 ? "text-[var(--accent)]" : value < 0 ? "text-[var(--danger)]" : "text-[var(--foreground)]";
}

function equityShare(value: number, total: number) {
  return total > 0 ? (Math.max(0, value) / total) * 100 : 0;
}

export function HoldingsExplorer({ holdings }: { holdings: Holding[] }) {
  const [query, setQuery] = useState("");
  const [provider, setProvider] = useState("all");
  const [assetClass, setAssetClass] = useState("all");
  const [performance, setPerformance] = useState<Performance>("all");
  const [sort, setSort] = useState<Sort>("value-desc");
  const [groupMode, setGroupMode] = useState<HoldingGroupMode>("none");
  const [display, setDisplay] = useState<Display>("table");
  const [hidden, setHidden] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [editingColumns, setEditingColumns] = useState(false);
  const [viewName,setViewName]=useState("");
  const [viewMessage,setViewMessage]=useState("");
  const rawViews=useSyncExternalStore(subscribeHoldingViews,readHoldingViews,serverHoldingViews);
  const views=useMemo(()=>parseHoldingViews(rawViews),[rawViews]);
  const existingView=views.find(v=>viewKey(v.name)===viewKey(viewName));
  const canSaveView=Boolean(viewName.trim())&&viewName.trim().length<=80&&query.length<=300&&(Boolean(existingView)||views.length<MAX_VIEWS);
  function applyView(v:HoldingView){
    setQuery(v.query);setProvider(v.provider);setAssetClass(v.assetClass);setPerformance(v.performance);setSort(v.sort);setGroupMode(v.groupMode);setDisplay(v.display);setVisibleCount(PAGE_SIZE);setViewName(v.name);setViewMessage("Pohled načten.");
  }
  const rawColumns = useSyncExternalStore(subscribeHoldingColumns, readHoldingColumns, serverHoldingColumns);
  const columns = useMemo(() => parseHoldingColumns(rawColumns), [rawColumns]);
  const hasColumn = (id: HoldingColumn) => columns.includes(id);
  const labels: Record<HoldingColumn, string> = { account: "Platforma / účet", assetClass: "Třída", quantity: "Množství", value: "Hodnota", share: "Podíl", pnl: "P/L" };
  function toggleColumn(id: HoldingColumn) {
    saveHoldingColumns(hasColumn(id) ? columns.filter(column => column !== id) : [...columns,id]);
  }
  function changeSort(next: Sort) {
    setSort(next);
    setVisibleCount(PAGE_SIZE);
  }
  function sortHeader(label: string, asc: Sort, desc: Sort, align = "") {
    return <th scope="col" className={align} aria-sort={sort === asc ? "ascending" : sort === desc ? "descending" : "none"}>
      <button type="button" className="inline-flex min-h-8 items-center gap-1 font-semibold hover:text-[var(--accent)]"
        onClick={() => changeSort(sort === asc ? desc : asc)}>
        {label}<span aria-hidden="true">{sort === asc ? "↑" : sort === desc ? "↓" : "↕"}</span>
      </button>
    </th>;
  }

  const allProviders = useMemo(() =>
    [...new Set(holdings.map((item) => item.provider))].sort((a, b) => providerLabel(a).localeCompare(providerLabel(b), "cs")),
    [holdings],
  );
  const allClasses = useMemo(() =>
    [...new Set(holdings.map((item) => item.assetClass))].sort((a, b) => a.localeCompare(b, "cs")),
    [holdings],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("cs-CZ");
    return holdings.filter((item) => {
      if (provider !== "all" && item.provider !== provider) return false;
      if (assetClass !== "all" && item.assetClass !== assetClass) return false;
      if (performance === "unknown" && item.pnlCzk !== null) return false;
      if (performance === "positive" && !(item.pnlCzk !== null && item.pnlCzk > 0)) return false;
      if (performance === "negative" && !(item.pnlCzk !== null && item.pnlCzk < 0)) return false;
      if (!needle) return true;
      return [item.symbol, item.name, item.accountName, providerLabel(item.provider), item.assetClass]
        .some((value) => value.toLocaleLowerCase("cs-CZ").includes(needle));
    }).sort((a, b) => {
      let result = 0;
      if (sort === "value-desc") result = b.valueCzk - a.valueCzk;
      else if (sort === "value-asc") result = a.valueCzk - b.valueCzk;
      else if (sort === "name" || sort === "name-desc") result = a.symbol.localeCompare(b.symbol, "cs") * (sort === "name" ? 1 : -1);
      else {
        // Unknown P/L is never interpreted as zero for ordering or display.
        if (a.pnlCzk === null && b.pnlCzk !== null) return 1;
        if (b.pnlCzk === null && a.pnlCzk !== null) return -1;
        result = sort === "pnl-desc"
          ? (b.pnlCzk ?? 0) - (a.pnlCzk ?? 0)
          : (a.pnlCzk ?? 0) - (b.pnlCzk ?? 0);
      }
      return result || a.symbol.localeCompare(b.symbol, "cs") || a.id.localeCompare(b.id);
    });
  }, [holdings, query, provider, assetClass, performance, sort]);

  const totalKnownValue = useMemo(
    () => holdings.reduce((sum, holding) => sum + Math.max(0, holding.valueCzk), 0),
    [holdings],
  );
  const filteredValue = filtered.reduce((sum, holding) => sum + Math.max(0, holding.valueCzk), 0);
  const shown = filtered.slice(0, visibleCount);
  const groups = useMemo(() => groupHoldings(filtered, groupMode), [filtered, groupMode]);
  const visibleGroups = useMemo(() => sliceHoldingGroups(groups, visibleCount), [groups, visibleCount]);
  const hasMore = shown.length < filtered.length;
  const active = Boolean(query.trim()) || provider !== "all" || assetClass !== "all" || performance !== "all" || sort !== "value-desc" || groupMode !== "none";

  function reset() {
    setQuery("");
    setProvider("all");
    setAssetClass("all");
    setPerformance("all");
    setSort("value-desc");
    setGroupMode("none");
    setVisibleCount(PAGE_SIZE);
  }

  function displayMoney(value: number | null, withSign = false) {
    return hidden ? "••••••" : withSign ? pnlLabel(value) : money(value);
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[var(--border)] bg-black/[.09] p-3 sm:p-4">
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-[minmax(180px,1.3fr)_repeat(3,minmax(125px,1fr))_minmax(140px,1fr)]">
          <label className="min-w-0">
            <span className="mb-1.5 block text-[10px] font-medium text-[var(--muted)]">Hledat pozici</span>
            <input
              value={query}
              type="search"
              onChange={(event) => { setQuery(event.target.value); setVisibleCount(PAGE_SIZE); }}
              placeholder="Ticker, název, účet…"
              className="finance-field h-10 w-full min-w-0 text-[12px]"
            />
          </label>
          <label className="min-w-0">
            <span className="mb-1.5 block text-[10px] font-medium text-[var(--muted)]">Platforma</span>
            <select value={provider} onChange={(event) => { setProvider(event.target.value); setVisibleCount(PAGE_SIZE); }} className="finance-field h-10 w-full text-[12px]">
              <option value="all">Všechny platformy</option>
              {provider!=="all"&&!allProviders.includes(provider)?<option value={provider}>{providerLabel(provider)} (bez pozic)</option>:null}
              {allProviders.map((item) => <option key={item} value={item}>{providerLabel(item)}</option>)}
            </select>
          </label>
          <label className="min-w-0">
            <span className="mb-1.5 block text-[10px] font-medium text-[var(--muted)]">Třída aktiv</span>
            <select value={assetClass} onChange={(event) => { setAssetClass(event.target.value); setVisibleCount(PAGE_SIZE); }} className="finance-field h-10 w-full text-[12px]">
              <option value="all">Všechna aktiva</option>
              {assetClass!=="all"&&!allClasses.includes(assetClass)?<option value={assetClass}>{assetClass} (bez pozic)</option>:null}
              {allClasses.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="min-w-0">
            <span className="mb-1.5 block text-[10px] font-medium text-[var(--muted)]">Nerealizovaný P/L</span>
            <select value={performance} onChange={(event) => { setPerformance(event.target.value as Performance); setVisibleCount(PAGE_SIZE); }} className="finance-field h-10 w-full text-[12px]">
              <option value="all">Všechny výsledky</option>
              <option value="positive">Kladný</option>
              <option value="negative">Záporný</option>
              <option value="unknown">Neznámý</option>
            </select>
          </label>
          <label className="min-w-0">
            <span className="mb-1.5 block text-[10px] font-medium text-[var(--muted)]">Řadit</span>
            <select value={sort} onChange={(event) => { setSort(event.target.value as Sort); setVisibleCount(PAGE_SIZE); }} className="finance-field h-10 w-full text-[12px]">
              <option value="value-desc">Hodnota ↓</option>
              <option value="value-asc">Hodnota ↑</option>
              <option value="pnl-desc">P/L ↓</option>
              <option value="pnl-asc">P/L ↑</option>
              <option value="name">Ticker A–Z</option>
              <option value="name-desc">Ticker Z–A</option>
            </select>
          </label>
        </div>
      </div>

      <details className="rounded-xl border border-[var(--border)] p-3" data-holding-views>
        <summary className="cursor-pointer text-xs font-semibold">Uložené pohledy ({views.length})</summary>
        <p className="mt-2 text-xs text-[var(--muted)]">Pohled uloží vyhledávání, filtry, řazení, seskupení a režim tabulka/karty do tohoto prohlížeče. Neukládá částky ani nemění maskování. Vyhledávací text může obsahovat název účtu.</p>
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event=>{event.preventDefault();if(!canSaveView)return;saveHoldingViews(upsertHoldingView(views,{name:viewName.trim(),query,provider,assetClass,performance,sort,groupMode,display}));setViewMessage("Pohled uložen.");}}>
          <label className="min-w-0 flex-1 text-xs">Název pohledu
            <input maxLength={80} value={viewName} onChange={event=>{setViewName(event.target.value);setViewMessage("");}} placeholder="Např. ETF podle hodnoty" className="finance-field mt-1 h-10 w-full"/>
          </label>
          <button type="submit" disabled={!canSaveView} className="finance-action disabled:opacity-40">{existingView?"Přepsat pohled":"Uložit pohled"}</button>
        </form>
        {query.length>300?<p className="mt-1 text-xs text-[var(--warning)]">Pro uložení zkrať hledání na 300 znaků.</p>:null}
        <p className="mt-1 text-xs text-[var(--muted)]" role="status">{viewMessage}</p>
        {views.length?<div className="mt-2 flex flex-wrap gap-2">{views.map(v=><div key={viewKey(v.name)} className="flex max-w-full items-center gap-1 rounded-lg border border-[var(--border)]">
          <button type="button" className="finance-action max-w-[240px] truncate" title={v.name} onClick={()=>applyView(v)}>{v.name}</button>
          <button type="button" aria-label={"Odstranit pohled: "+v.name} className="finance-action" onClick={()=>{saveHoldingViews(views.filter(item=>viewKey(item.name)!==viewKey(v.name)));setViewMessage("Pohled odstraněn.");}}>×</button>
        </div>)}</div>:null}
      </details>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p role="status" aria-live="polite" className="text-[12px] text-[var(--muted)]">
            Zobrazeno <span className="font-semibold text-[var(--foreground)]">{shown.length}</span> z {filtered.length} odpovídajících pozic
            {filtered.length !== holdings.length ? " · celkem " + holdings.length : ""}
          </p>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            Hodnota vyfiltrovaných pozic: <span className="font-semibold text-[var(--foreground)]">{displayMoney(filteredValue)}</span>
            {!hidden && totalKnownValue > 0 ? " · " + equityShare(filteredValue, totalKnownValue).toLocaleString("cs-CZ", { maximumFractionDigits: 1 }) + " % hodnoty evidovaných pozic" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {active ? <button type="button" onClick={reset} className="rounded-lg px-2 py-2 text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--accent)]">Vymazat filtry</button> : null}
          <button type="button" title="Skrývá částky, množství, podíly a barevné označení P/L v tomto přehledu; nejedná se o bezpečnostní funkci." onClick={() => setHidden((previous) => !previous)} aria-pressed={hidden} className="finance-action !min-h-9 !px-3">{hidden ? "Zobrazit částky" : "Skrýt částky"}</button>
          {display === "table" ? <button type="button" aria-expanded={editingColumns} aria-controls="holding-columns"
            onClick={() => setEditingColumns(value => !value)} className="finance-action hidden !min-h-9 !px-3 md:inline-flex">Sloupce</button> : null}
          <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
            Seskupit
            <select aria-label="Seskupit pozice" value={groupMode} onChange={event => {
              setGroupMode(event.target.value as HoldingGroupMode); setVisibleCount(PAGE_SIZE);
            }} className="finance-field h-9 min-w-0 text-xs">
              <option value="none">Bez seskupení</option>
              <option value="provider">Platforma</option>
              <option value="assetClass">Třída aktiv</option>
            </select>
          </label>
          <div role="group" aria-label="Režim zobrazení pozic" className="flex rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] p-1">
            <button type="button" onClick={() => setDisplay("table")} aria-pressed={display === "table"} className={["rounded-lg px-3 py-1.5 text-[11px] font-semibold transition", display === "table" ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "text-[var(--muted)] hover:text-white"].join(" ")}>Tabulka</button>
            <button type="button" onClick={() => setDisplay("cards")} aria-pressed={display === "cards"} className={["rounded-lg px-3 py-1.5 text-[11px] font-semibold transition", display === "cards" ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "text-[var(--muted)] hover:text-white"].join(" ")}>Karty</button>
          </div>
        </div>
      </div>

      {editingColumns && display === "table" ? (
        <div id="holding-columns" className="hidden rounded-xl border border-[var(--border)] p-3 md:block">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold">Viditelné sloupce tabulky</p>
            <button type="button" className="finance-action !min-h-9" onClick={() => saveHoldingColumns([...HOLDING_COLUMNS])}>Obnovit sloupce</button>
          </div>
          <div className="mt-2 flex flex-wrap gap-3">
            <span className="text-xs text-[var(--muted)]">Aktivum · vždy</span>
            {HOLDING_COLUMNS.map(id => <label key={id} className="flex min-h-9 items-center gap-2 text-xs">
              <input type="checkbox" checked={hasColumn(id)} onChange={() => toggleColumn(id)} />{labels[id]}
            </label>)}
          </div>
        </div>
      ) : null}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-black/[.08] px-5 py-10 text-center">
          <p className="text-sm font-semibold">Žádné odpovídající pozice</p>
          <p className="mt-2 text-xs text-[var(--muted)]">Změň vyhledávání, platformu, třídu aktiv nebo filtr P/L.</p>
          <button type="button" onClick={reset} className="finance-action mt-4">Zobrazit všechny pozice</button>
        </div>
      ) : (
        <>
          {visibleGroups.map(group => {
            const groupRows = groupMode === "none" ? shown : group.rows;
            return <section key={group.key} data-holding-group={groupMode === "none" ? "none" : group.key} className="min-w-0 space-y-3">
              {groupMode !== "none" ? <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] p-3">
                <div>
                  <h3 className="text-sm font-semibold">{groupMode === "provider" ? providerLabel(group.key) : group.key}</h3>
                  <p className="mt-1 text-[11px] text-[var(--muted)]">{group.count} pozic · zobrazeno {group.rows.length}</p>
                </div>
                <div className="flex flex-wrap items-start gap-4 text-xs">
                  <div><p className="text-[var(--muted)]">Hodnota skupiny</p><p className="mt-1 font-semibold tabular-nums">{displayMoney(group.valueCzk)}</p></div>
                  {!hidden ? <div><p className="text-[var(--muted)]">Podíl kladných hodnot</p><p className="mt-1 tabular-nums">{equityShare(group.positiveValueCzk,totalKnownValue).toLocaleString("cs-CZ",{maximumFractionDigits:1})} %</p></div> : null}
                  <div><p className="text-[var(--muted)]">P/L skupiny</p><p className={["mt-1 font-semibold tabular-nums",hidden ? "text-[var(--muted)]" : pnlColor(group.pnlCzk)].join(" ")}>{displayMoney(group.pnlCzk,true)}</p>
                    {!hidden && group.unknownPnlCount > 0 ? <p className="mt-1 text-[11px] text-[var(--muted)]">Neúplné · {group.unknownPnlCount} bez P/L</p> : null}
                  </div>
                </div>
                <p className="w-full text-[10px] text-[var(--muted)]">Mezisoučet zahrnuje všechny vyfiltrované pozice skupiny, i ty mimo aktuální zobrazení.</p>
              </div> : null}
          <div className={display === "cards" ? "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" : "grid grid-cols-1 gap-2.5 md:hidden"}>
            {groupRows.map((holding) => {
              const color = providerColor(holding.provider);
              const share = equityShare(holding.valueCzk, totalKnownValue);
              return (
                <Link key={holding.id} href={positionHref(holding)} prefetch={false} className="finance-account-card group relative min-w-0 overflow-hidden px-3.5 py-3.5 sm:px-4" title={"Detail " + holding.symbol}>
                  <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[2px]" style={{ background: "linear-gradient(90deg, " + color + ", transparent 75%)" }} />
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold text-[var(--foreground)] group-hover:text-[var(--accent)]">{holding.symbol}</p>
                      <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">{holding.name}</p>
                    </div>
                    <span className="shrink-0 rounded-lg border border-[var(--border)] bg-white/[.03] px-2 py-1 text-[10px] text-[var(--muted)]">{holding.assetClass}</span>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-[10px] text-[var(--muted)]">Hodnota</p>
                      <p className="mt-1 break-words text-[17px] font-semibold tracking-[-.04em] tabular-nums">{displayMoney(holding.valueCzk)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] text-[var(--muted)]">P/L</p>
                      <p className={["mt-1 text-[12px] font-semibold tabular-nums", hidden ? "text-[var(--muted)]" : pnlColor(holding.pnlCzk)].join(" ")}>{displayMoney(holding.pnlCzk, true)}</p>
                    </div>
                  </div>
                  {!hidden ? <div className="finance-meter mt-3 !h-[5px]" aria-label={"Podíl na známých pozicích: " + share.toLocaleString("cs-CZ", { maximumFractionDigits: 1 }) + " %"}>
                    <span style={{ width: share + "%", backgroundColor: color }} />
                  </div> : null}
                  <p className="mt-2 truncate text-[11px] text-[var(--muted)]">{holding.accountName} · {hidden ? "••••••" : holding.quantity.toLocaleString("cs-CZ", { maximumFractionDigits: 8 })} jednotek</p>
                  <p className="mt-2 text-[11px] font-semibold text-[var(--accent)]">{["stock", "etf", "crypto"].includes(holding.assetClass) ? "Graf ceny + moje obchody ↗" : "Otevřít detail ↗"}</p>
                </Link>
              );
            })}
          </div>

          {display === "table" ? (
            <div className="finance-scrollbar hidden overflow-x-auto rounded-[15px] border border-[var(--border)] md:block">
              <table className="finance-data-table w-full text-left" style={{minWidth: 170 + columns.length * 120}}>
                <thead><tr>
                  {sortHeader("Aktivum", "name", "name-desc")}
                  {hasColumn("account") ? <th scope="col">Platforma / účet</th> : null}
                  {hasColumn("assetClass") ? <th scope="col">Třída</th> : null}
                  {hasColumn("quantity") ? <th scope="col" className="text-right">Množství</th> : null}
                  {hasColumn("value") ? sortHeader("Hodnota", "value-asc", "value-desc", "text-right") : null}
                  {hasColumn("share") ? <th scope="col" className="text-right">Podíl</th> : null}
                  {hasColumn("pnl") ? sortHeader("P/L", "pnl-asc", "pnl-desc", "text-right") : null}
                </tr></thead>
                <tbody>
                  {groupRows.map((holding) => (
                    <tr key={holding.id}>
                      <td>
                        <Link href={positionHref(holding)} prefetch={false} className="text-[13px] font-semibold text-[var(--foreground)] transition hover:text-[var(--accent)]">{holding.symbol} ↗</Link>
                        <p className="mt-1 max-w-[210px] truncate text-[11px] text-[var(--muted)]" title={holding.name}>{holding.name}</p>
                      </td>
                      {hasColumn("account") ? <td>
                        <p className="flex items-center gap-2 text-[12px] font-medium"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: providerColor(holding.provider) }} />{providerLabel(holding.provider)}</p>
                        <p className="mt-1 max-w-[180px] truncate text-[11px] text-[var(--muted)]">{holding.accountName}</p>
                      </td> : null}
                      {hasColumn("assetClass") ? <td className="text-[12px] text-[var(--muted)]">{holding.assetClass}</td> : null}
                      {hasColumn("quantity") ? <td className="text-right text-[12px] tabular-nums">{hidden ? "••••••" : holding.quantity.toLocaleString("cs-CZ", { maximumFractionDigits: 8 })}</td> : null}
                      {hasColumn("value") ? <td className="text-right text-[13px] font-semibold tabular-nums">{displayMoney(holding.valueCzk)}</td> : null}
                      {hasColumn("share") ? <td className="text-right text-[12px] tabular-nums">{hidden ? "••••••" : equityShare(holding.valueCzk, totalKnownValue).toLocaleString("cs-CZ", { maximumFractionDigits: 1 }) + " %"}</td> : null}
                      {hasColumn("pnl") ? <td className={["text-right text-[12px] font-semibold tabular-nums", hidden ? "text-[var(--muted)]" : pnlColor(holding.pnlCzk)].join(" ")}>{displayMoney(holding.pnlCzk, true)}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
            </section>;
          })}

          {hasMore ? (
            <div className="flex flex-col items-center gap-2 pt-2">
              <p className="text-[11px] text-[var(--muted)]">Další pozice jsou načtené, ale zatím skryté pro přehlednost.</p>
              <button type="button" className="finance-action" onClick={() => setVisibleCount((previous) => previous + PAGE_SIZE)}>
                Zobrazit dalších {Math.min(PAGE_SIZE, filtered.length - shown.length)} pozic
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
