"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { MAX_FAVORITES, parseFavorites, readFavorites, saveFavorites, serverFavorites, subscribeFavorites, toggleFavorite, moveFavorite, favoriteShortcutIndex } from "@/lib/shared/workspace-favorites";
import { subscribeTheme, readTheme, serverTheme } from "@/lib/shared/workspace-theme";
import { subscribeMask, readMask, serverMask, writeMask } from "@/lib/shared/workspace-mask";
import { subscribePrivacy, readPrivacy, serverPrivacy, writePrivacy } from "@/lib/shared/workspace-privacy";
import { subscribeDensity, readDensity, serverDensity, writeDensity } from "@/lib/shared/workspace-density";
import {readPlanAutosave,serverPlanAutosave,subscribePlanAutosave} from "@/lib/shared/plan-autosave-session";

type IconName =
  | "overview" | "holdings" | "performance" | "history" | "indices" | "insights"
  | "plan" | "simulator" | "xray" | "analyst" | "reports" | "journal" | "transactions"
  | "cash" | "accounts" | "connections" | "settings";

type NavigationItem = { href: string; label: string; icon: IconName; keywords?: string };

const navigationGroups: Array<{ title: string; items: NavigationItem[] }> = [
  {
    title: "Portfolio",
    items: [
      { href: "/", label: "Přehled", icon: "overview", keywords: "dashboard majetek" },
      { href: "/accounts", label: "Účty", icon: "accounts", keywords: "trading212 kraken mintos investown phantom" },
      { href: "/investments", label: "Investice", icon: "holdings", keywords: "akcie etf crypto pozice" },
      { href: "/performance", label: "Výkonnost", icon: "performance", keywords: "zisk výnos xirr pnl" },
      { href: "/cash-flow", label: "Peněžní toky", icon: "cash", keywords: "vklady výběry převody" },
    ],
  },
  {
    title: "Analýza a plánování",
    items: [
      { href: "/history", label: "Historie", icon: "history", keywords: "vývoj graf" },
      { href: "/indices", label: "Světové indexy", icon: "indices", keywords: "sp500 sp 500 nasdaq nasdaq100 ftse all world dow dax trhy graf porovnání" },
      { href: "/insights", label: "Analýzy", icon: "insights" },
      { href: "/plan", label: "Plán", icon: "plan", keywords: "cíle" },
      { href: "/simulator", label: "Simulátor", icon: "simulator", keywords: "investice složené úročení inflace fire důchod kalkulačka" },
      { href: "/xray", label: "Portfolio X-Ray", icon: "xray", keywords: "ETF podkladové akcie expozice krypto koncentrace váhy" },
      { href: "/analyst", label: "AI analytik", icon: "analyst" },
      { href: "/reports", label: "Reporty", icon: "reports" },
    ],
  },
  {
    title: "Evidence",
    items: [
      { href: "/transactions", label: "Transakce", icon: "transactions", keywords: "obchody ledger" },
      { href: "/journal", label: "Deník", icon: "journal" },
    ],
  },
  {
    title: "Nastavení",
    items: [
      { href: "/connections", label: "Propojení", icon: "connections", keywords: "api import synchronizace" },
      { href: "/settings", label: "Nastavení", icon: "settings" },
    ],
  },
];

const allNavigation = navigationGroups.flatMap((group) => group.items);
const favoritePaths=allNavigation.map(item=>item.href);
const navigationByPath=new Map(allNavigation.map(item=>[item.href,item]));

const icons: Record<IconName, ReactNode> = {
  overview: <><rect x="3" y="3" width="7" height="8" rx="1.3" /><rect x="14" y="3" width="7" height="5" rx="1.3" /><rect x="14" y="12" width="7" height="9" rx="1.3" /><rect x="3" y="15" width="7" height="6" rx="1.3" /></>,
  holdings: <><path d="M3 3v18h18" /><path d="m6 16 5-5 4 3 6-8" /></>,
  performance: <><path d="M3 17 9 11l4 4 8-9" /><path d="M15 6h6v6" /></>,
  history: <><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /><path d="M12 7v5l4 2" /></>,
  indices: <><path d="M3 3v18h18" /><path d="m6 16 4-6 4 3 5-8" /><circle cx="19" cy="5" r="1.5"/><path d="M6 7h3M15 18h4" /></>,
  insights: <><path d="M12 2 9.8 9.8 2 12l7.8 2.2L12 22l2.2-7.8L22 12l-7.8-2.2z" /></>,
  plan: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  simulator: <><path d="M3 20V4m0 16h18M6 16l5-6 4 3 5-8"/><circle cx="20" cy="5" r="1"/></>,
  xray: <><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M7 10h6m-3-3v6"/></>,
  analyst: <><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M9 2v3m6-3v3M8 12h.01M16 12h.01M8 16c2 1.5 6 1.5 8 0" /></>,
  reports: <><path d="M6 2h9l5 5v15H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" /><path d="M14 2v6h6M8 13h8M8 17h8" /></>,
  journal: <><path d="M5 3h14v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path d="M8 7h7M8 11h7M8 15h4" /></>,
  transactions: <><path d="M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4" /></>,
  cash: <><rect x="2" y="5" width="20" height="14" rx="3" /><circle cx="12" cy="12" r="3" /><path d="M6 9h.01M18 15h.01" /></>,
  accounts: <><rect x="3" y="5" width="18" height="15" rx="2" /><path d="M3 10h18M7 15h4" /></>,
  connections: <><path d="M9 7V4m6 3V4M7 7h10v5a5 5 0 0 1-10 0V7ZM12 17v4" /><path d="M5 12H3m18 0h-2" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .2.2 1.2 1.4-2.1 3.5-1.9-.6a8 8 0 0 1-1.8 1l-.4 2h-4l-.4-2a8 8 0 0 1-1.8-1l-1.9.6-2.1-3.5 1.4-1.6a8 8 0 0 1 0-2l-1.4-1.6 2.1-3.5 1.9.6a8 8 0 0 1 1.8-1l.4-2h4l.4 2a8 8 0 0 1 1.8 1l1.9-.6 2.1 3.5-1.4 1.6a8 8 0 0 1 0 2Z" transform="translate(0 -2) scale(.9) translate(1.3 1.3)" /></>,
};

function NavIcon({ name, className = "h-[18px] w-[18px]" }: { name: IconName; className?: string }) {
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      {icons[name]}
    </svg>
  );
}

function Brand() {
  return (
    <Link href="/" prefetch={false} className="group flex items-center gap-3 rounded-xl outline-offset-4">
      <span className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-[var(--accent)] text-[var(--background)] shadow-[0_6px_24px_rgba(75,219,176,.16)]">
        <svg aria-hidden="true" viewBox="0 0 28 28" className="h-7 w-7" fill="none"><path d="M5 20V8h6M5 14h6M14 20V8l4.5 8L23 8v12" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
      <span className="leading-none">
        <span className="block text-[17px] font-bold tracking-[-.045em] text-white">Finance<span className="text-[var(--accent)]">OS</span></span>
        <span className="mt-1.5 block text-[10px] font-medium uppercase tracking-[.19em] text-[var(--muted)]">Investiční centrum</span>
      </span>
    </Link>
  );
}

function NavItem({ item, pathname, onNavigate }: { item: NavigationItem; pathname: string; onNavigate?: () => void }) {
  const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(item.href + "/");
  return (
    <Link
      href={item.href}
      prefetch={false}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={[
        "group relative flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors",
        active
          ? "bg-[var(--accent)]/[.105] text-[var(--foreground)]"
          : "text-[var(--muted)] hover:translate-x-0.5 hover:bg-white/[.055] hover:text-[var(--foreground)]",
      ].join(" ")}
    >
      {active ? <span aria-hidden="true" className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full bg-[var(--accent)]" /> : null}
      <NavIcon name={item.icon} className={active ? "h-[18px] w-[18px] shrink-0 text-[var(--accent)]" : "h-[18px] w-[18px] shrink-0 text-[var(--muted)] group-hover:text-[var(--foreground)]"} />
      <span className="min-w-0 break-words">{item.label}</span>
      {active ? <span aria-hidden="true" className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" /> : null}
    </Link>
  );
}

function NavSections({ pathname, favorites, onToggle, onMove, onNavigate }: { pathname: string; favorites: string[]; onToggle:(href:string)=>void; onMove:(href:string,direction:-1|1)=>void; onNavigate?: () => void }) {
  const [editing,setEditing]=useState(false);
  return (
    <nav aria-label="Hlavní navigace" className="space-y-5">
      <section aria-label="Oblíbené stránky" className="space-y-1">
        <div className="flex items-center justify-between gap-1 px-3">
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[var(--muted)]/85">Oblíbené · {favorites.length}/{MAX_FAVORITES}</p>
          <button type="button" aria-expanded={editing} onClick={()=>setEditing(value=>!value)} className="min-h-9 rounded-lg px-1 text-[11px] text-[var(--accent)]">{editing?"Hotovo":"Pořadí"}</button>
        </div>
        {favorites.length ? favorites.map((href,index)=>{
          const item=navigationByPath.get(href);
          return item?<div key={href} className="flex items-center gap-1" data-favorite-path={href}>
            <div className="min-w-0 flex-1"><NavItem item={item} pathname={pathname} onNavigate={onNavigate}/></div>
            {editing?<div className="flex shrink-0 gap-1">
              <button type="button" disabled={index===0} onClick={()=>onMove(href,-1)} aria-label={"Posunout oblíbenou nahoru: "+item.label} className="h-10 w-9 rounded-lg border border-[var(--border)] disabled:opacity-30">↑</button>
              <button type="button" disabled={index===favorites.length-1} onClick={()=>onMove(href,1)} aria-label={"Posunout oblíbenou dolů: "+item.label} className="h-10 w-9 rounded-lg border border-[var(--border)] disabled:opacity-30">↓</button>
            </div>:<kbd aria-hidden="true" title={"Alt + Shift + "+(index+1)} className="hidden shrink-0 pr-2 text-[10px] text-[var(--muted)] lg:block">{index+1}</kbd>}
          </div>:null;
        }):<p className="px-3 text-[11px] leading-5 text-[var(--muted)]">Přidej stránky hvězdičkou v navigaci.</p>}
        {favorites.length>0?<p className="hidden px-3 text-[10px] leading-5 text-[var(--muted)] lg:block">Alt + Shift + 1–8 · rychlý přechod</p>:null}
        {favorites.length>=MAX_FAVORITES?<p className="px-3 text-[11px] leading-5 text-[var(--muted)]">Odeber některou oblíbenou stránku, pokud chceš přidat další.</p>:null}
      </section>
      {navigationGroups.map((group) => (
        <div key={group.title}>
          <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[.21em] text-[var(--muted)]/85">{group.title}</p>
          <div className="space-y-0.5">
            {group.items.map(item=>{
              const favorite=favorites.includes(item.href);
              return <div key={item.href} className="flex items-center gap-1">
                <div className="min-w-0 flex-1"><NavItem item={item} pathname={pathname} onNavigate={onNavigate}/></div>
                <button type="button" onClick={()=>onToggle(item.href)} aria-label={(favorite?"Odebrat z oblíbených: ":"Přidat do oblíbených: ")+item.label}
                  aria-pressed={favorite} disabled={!favorite&&favorites.length>=MAX_FAVORITES}
                  className="flex h-10 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-white/[.05] aria-pressed:text-[var(--accent)] disabled:opacity-30">
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill={favorite?"currentColor":"none"} strokeWidth="1.6" strokeLinejoin="round"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3Z"/></svg>
                </button>
              </div>;
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

export function AppShell({ children, preview = false }: { children: ReactNode; preview?: boolean }) {
  const planAutosave=useSyncExternalStore(subscribePlanAutosave,readPlanAutosave,serverPlanAutosave);
  const density = useSyncExternalStore(subscribeDensity, readDensity, serverDensity);
  const privacy=useSyncExternalStore(subscribePrivacy,readPrivacy,serverPrivacy);
  const masked=useSyncExternalStore(subscribeMask,readMask,serverMask);
  const theme=useSyncExternalStore(subscribeTheme,readTheme,serverTheme);
  const rawFavorites=useSyncExternalStore(subscribeFavorites,readFavorites,serverFavorites);
  const favorites=useMemo(()=>parseFavorites(rawFavorites,favoritePaths),[rawFavorites]);
  function updateFavorite(href:string){saveFavorites(toggleFavorite(parseFavorites(readFavorites(),favoritePaths),href,favoritePaths),favoritePaths); }
  function reorderFavorite(href:string,direction:-1|1){saveFavorites(moveFavorite(parseFavorites(readFavorites(),favoritePaths),href,direction,favoritePaths),favoritePaths); }
  const curtainButtonRef=useRef<HTMLButtonElement>(null);
  const privacyToggleRef=useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const router = useRouter();
  const [activeSearchIndex, setActiveSearchIndex] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const searchDialogRef = useRef<HTMLElement>(null);
  const mobileDialogRef = useRef<HTMLDivElement>(null);
  const menuCloseRef = useRef<HTMLButtonElement>(null);
  const currentPage = [...allNavigation].reverse().find((item) => item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(item.href + "/")) || allNavigation[0];
  const searchResults = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("cs-CZ");
    return needle
      ? allNavigation.filter((item) => (item.label + " " + (item.keywords || "")).toLocaleLowerCase("cs-CZ").includes(needle))
      : allNavigation;
  }, [query]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (readPrivacy() || document.fullscreenElement || event.defaultPrevented || event.isComposing) return;
      const slot=favoriteShortcutIndex(event);
      if(slot!==null){
        // Never hijack active editing, modal dialogs, or either privacy mode.
        const editable=event.composedPath().some(node=>node instanceof HTMLElement&&(
          node.isContentEditable||node.matches('input,textarea,select,button,[role="textbox"],[role="combobox"],[role="spinbutton"]')));
        if(editable||readMask()||searchOpen||mobileOpen||document.querySelector('dialog[open],[aria-modal="true"]'))return;
        const href=parseFavorites(readFavorites(),favoritePaths)[slot];
        if(href){event.preventDefault();router.push(href);}
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setActiveSearchIndex(0);
        setSearchOpen((open) => !open);
        setMobileOpen(false);
      } else if (event.key === "Escape") {
        setSearchOpen(false);
        setMobileOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router,searchOpen,mobileOpen]);

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    if (mobileOpen) menuCloseRef.current?.focus();
  }, [mobileOpen]);

  useEffect(() => {
    if (!mobileOpen && !searchOpen) return;
    function trapKeyboard(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      const dialog = searchOpen ? searchDialogRef.current : mobileDialogRef.current;
      if (!dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]',
      )].filter((item) => item.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", trapKeyboard);
    return () => document.removeEventListener("keydown", trapKeyboard);
  }, [mobileOpen, searchOpen]);

  function chooseSearchResult(href: string) {
    setSearchOpen(false);
    setQuery("");
    setActiveSearchIndex(0);
    router.push(href);
  }

  function closeCurtain(){
    writePrivacy(false);
    privacyToggleRef.current?.focus();
  }
  function openCurtain(){
    setMobileOpen(false);
    setSearchOpen(false);
    writePrivacy(true);
    curtainButtonRef.current?.focus();
  }
  return (
    <>
    <div data-finance-workspace="" data-workspace-density={density} data-workspace-theme={theme} className="min-h-screen lg:grid lg:grid-cols-[246px_minmax(0,1fr)]">
      <a href="#main-content" className="skip-link">Přeskočit na obsah</a>

      <aside className="finance-sidebar finance-scrollbar sticky top-0 hidden h-screen flex-col overflow-y-auto border-r border-[var(--border)] bg-[var(--sidebar)] px-3 py-5 lg:flex">
        <div className="px-3 pb-7 pt-1"><Brand /></div>
        <NavSections pathname={pathname} favorites={favorites} onToggle={updateFavorite} onMove={reorderFavorite} />
        <div className="mt-auto pt-8">
          <div className="rounded-2xl border border-[var(--accent)]/15 bg-[var(--accent)]/[.045] px-3 py-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--foreground)]">
              <span className="h-2 w-2 rounded-full bg-[var(--accent)] shadow-[0_0_12px_var(--accent)]" /> {preview ? "Testovací profil" : "Lokální režim"}
            </div>
            <p className="mt-1.5 text-[11px] leading-[1.65] text-[var(--muted)]">{preview ? "Izolovaná databáze. Živá připojení a synchronizace jsou vypnuté." : "Data a přístupové údaje zůstávají v tomto zařízení."}</p>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="finance-topbar sticky top-0 z-30 flex h-[68px] items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--background)]/90 px-2 backdrop-blur-xl sm:gap-3 sm:px-7 lg:h-[74px] lg:px-9">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-3">
            <button type="button" onClick={() => setMobileOpen(true)} aria-label="Otevřít navigaci" aria-expanded={mobileOpen} aria-controls="mobile-navigation" className="touch-target flex h-10 w-9 shrink-0 sm:w-10 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--foreground)] hover:bg-white/[.05] lg:hidden">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </button>
            <div className="min-w-0">
              <p className="hidden text-[10px] font-semibold uppercase tracking-[.2em] text-[var(--muted)] sm:block">FinanceOS / {navigationGroups.find((group) => group.items.some((item) => item.href === currentPage.href))?.title}</p>
              {preview ? <span data-finance-preview="" title="Izolovaný testovací profil · živá synchronizace vypnutá" className="inline-block rounded border border-amber-500/60 bg-amber-500/10 px-1.5 text-[10px] font-bold tracking-wide text-[var(--foreground)]">PREVIEW</span> : null}
              <p data-current-page-label className="break-words text-sm font-semibold leading-tight tracking-tight text-[var(--foreground)] sm:mt-0.5 sm:text-base">{currentPage.label}</p>
            </div>
          </div>
          <div data-topbar-actions className="flex shrink-0 items-center gap-1 sm:gap-2">
            {planAutosave.status!=="off"?<Link href="/settings" prefetch={false} title={planAutosave.message} aria-label={planAutosave.message} className="flex h-10 w-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] text-xs text-[var(--muted)] xl:w-auto xl:px-2"><span aria-hidden="true" className={planAutosave.status==="blocked"?"text-[var(--warning)]":"text-[var(--accent)]"}>{planAutosave.status==="saving"?"↻":planAutosave.status==="blocked"?"!":"✓"}</span><span className="hidden xl:inline">{planAutosave.status==="saving"?"Plány: ukládám":planAutosave.status==="blocked"?"Plány: pozastaveno":"Plány: auto"}</span></Link>:null}
            <button type="button" onClick={()=>writeMask(!readMask())} aria-label="Maskování přehledu" aria-pressed={masked}
              title="Maskování přehledu a investic – ostatní stránky se zakryjí" className="touch-target flex h-10 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--muted)] sm:w-10 aria-pressed:border-[var(--accent)] aria-pressed:text-[var(--accent)]">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 12h.01M12 12h.01M17 12h.01" strokeWidth="3"/></svg>
            </button>
            <button ref={privacyToggleRef} type="button" onClick={openCurtain} aria-label="Zakrytí pracovní plochy" title="Zakrytí pracovní plochy – režim soukromí" aria-pressed={privacy}
              className="touch-target flex h-10 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--muted)] sm:w-10 hover:text-[var(--foreground)]">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M2 12s3.5-6 10-6c2.1 0 4 .6 5.5 1.5M22 12s-1.6 2.8-4.5 4.5M6.5 7.5C3.6 9.2 2 12 2 12s3.5 6 10 6c1.1 0 2.1-.2 3-.5"/></svg>
            </button>
            <button type="button" onClick={() => writeDensity(density === "compact" ? "comfortable" : "compact")}
              aria-label="Kompaktní rozložení" aria-pressed={density === "compact"}
              title={density === "compact" ? "Přepnout na pohodlné rozložení" : "Přepnout na kompaktní rozložení"}
              className="finance-density-toggle hidden h-10 items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-xs font-medium text-[var(--muted)] hover:text-[var(--foreground)] lg:flex">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 15h18M9 9v11M15 9v11"/>
              </svg>
              <span className="hidden xl:inline">Kompaktní</span>
            </button>
            <button type="button" onClick={() => { setQuery(""); setActiveSearchIndex(0); setSearchOpen(true); }} aria-label="Hledat stránku" aria-keyshortcuts="Control+K Meta+K" className="flex h-10 w-9 shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white/[.025] text-xs font-medium text-[var(--muted)] transition hover:border-white/20 hover:text-white sm:w-10 xl:w-auto xl:min-w-[170px] xl:justify-between xl:px-3">
              <span className="flex items-center gap-2"><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m16 16 5 5" /></svg><span className="hidden xl:inline">Rychlý přechod</span></span>
              <kbd className="hidden rounded-md border border-white/10 bg-white/[.04] px-1.5 py-0.5 font-mono text-[10px] xl:inline">Ctrl K</kbd>
            </button>
            <Link href="/connections" prefetch={false} aria-label="Propojení" title="Propojení" className="flex h-10 w-9 shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent)]/[.09] text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)]/[.16] sm:w-10 xl:w-auto xl:px-4">
              <NavIcon name="connections" className="h-4 w-4" /><span className="hidden xl:inline">Propojení</span>
            </Link>
          </div>
        </header>
        <div id="main-content" tabIndex={-1} className="min-w-0 outline-none">
          <div data-finance-mask-notice="" className="mx-4 mt-4 rounded-xl border border-[var(--accent)]/25 bg-[var(--panel)] p-4 sm:mx-7">
            <p className="text-sm font-semibold">Maskování přehledu je aktivní</p>
            <p className="mt-1 text-xs leading-5 text-[var(--muted)]">Na dashboardu jsou viditelné názvy ukazatelů a rychlé odkazy. V investicích lze procházet abecední seznam instrumentů bez částek, množství a P/L. Ostatní stránky jsou zakryté, dokud maskování nevypneš. Jde o vizuální režim, nikoliv zabezpečení dat.</p>
            <button type="button" onClick={()=>writeMask(false)} className="finance-action mt-3">Vypnout maskování</button>
          </div>
          {children}
        </div>
      </div>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" id="mobile-navigation">
          <button type="button" className="absolute inset-0 bg-black/75 backdrop-blur-sm" aria-label="Zavřít navigaci" onClick={() => setMobileOpen(false)} />
          <div ref={mobileDialogRef} role="dialog" aria-modal="true" aria-label="Navigace FinanceOS" className="finance-scrollbar absolute bottom-0 left-0 top-0 flex w-[min(340px,88vw)] flex-col overflow-y-auto border-r border-[var(--border)] bg-[var(--sidebar)] px-4 py-5 shadow-2xl">
            <div className="mb-7 flex items-center justify-between">
              <Brand />
              <button ref={menuCloseRef} type="button" aria-label="Zavřít menu" onClick={() => setMobileOpen(false)} className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-white"><span aria-hidden="true" className="text-xl">×</span></button>
            </div>
            <NavSections pathname={pathname} favorites={favorites} onToggle={updateFavorite} onMove={reorderFavorite} onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      {searchOpen ? (
        <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/75 px-3 pt-[10vh] backdrop-blur-sm sm:pt-[14vh]" onMouseDown={(event) => { if (event.target === event.currentTarget) setSearchOpen(false); }}>
          <section ref={searchDialogRef} role="dialog" aria-modal="true" aria-label="Rychlý přechod na stránku" className="w-full max-w-lg overflow-hidden rounded-[24px] border border-white/15 bg-[var(--panel-strong)] shadow-[0_32px_100px_rgba(0,0,0,.6)]">
            <div className="flex items-center gap-3 border-b border-[var(--border)] px-5">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-[var(--accent)]"><circle cx="11" cy="11" r="7" /><path d="m16 16 5 5" /></svg>
              <input
                ref={searchRef}
                type="search"
                role="combobox"
                aria-expanded="true"
                aria-autocomplete="list"
                aria-controls="finance-command-results"
                aria-activedescendant={searchResults.length ? "finance-command-option-" + Math.min(activeSearchIndex, searchResults.length - 1) : undefined}
                aria-label="Hledat v navigaci"
                placeholder="Kam chceš přejít?"
                value={query}
                onChange={(event) => { setQuery(event.target.value); setActiveSearchIndex(0); }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" && searchResults.length) {
                    event.preventDefault();
                    setActiveSearchIndex((index) => (index + 1) % searchResults.length);
                  } else if (event.key === "ArrowUp" && searchResults.length) {
                    event.preventDefault();
                    setActiveSearchIndex((index) => (index - 1 + searchResults.length) % searchResults.length);
                  } else if (event.key === "Enter" && searchResults.length) {
                    event.preventDefault();
                    chooseSearchResult(searchResults[Math.min(activeSearchIndex, searchResults.length - 1)].href);
                  }
                }}
                className="h-[62px] w-full bg-transparent text-sm text-white outline-none placeholder:text-[var(--muted)]"
              />
              <button type="button" onClick={() => setSearchOpen(false)} aria-label="Zavřít hledání" className="rounded-md border border-white/10 px-2 py-1 text-xs text-[var(--muted)]">Esc</button>
            </div>
            <div id="finance-command-results" role="listbox" aria-label="Nalezené stránky" className="finance-scrollbar max-h-[min(60vh,490px)] overflow-y-auto p-2.5">
              {searchResults.length ? searchResults.map((item, index) => (
                <Link
                  key={item.href}
                  id={"finance-command-option-" + index}
                  role="option"
                  aria-selected={index === activeSearchIndex}
                  href={item.href}
                  prefetch={false}
                  onMouseEnter={() => setActiveSearchIndex(index)}
                  onClick={() => { setSearchOpen(false); setQuery(""); setActiveSearchIndex(0); }}
                  className={["flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-[var(--foreground)] transition focus:bg-[var(--accent)]/10", index === activeSearchIndex ? "bg-[var(--accent)]/[.09]" : "hover:bg-white/[.07]"].join(" ")}
                >
                  <NavIcon name={item.icon} className="h-[18px] w-[18px] text-[var(--accent)]" />
                  <span>{item.label}</span>
                  <span className="ml-auto text-xs text-[var(--muted)]">{item.href}</span>
                </Link>
              )) : <p className="px-4 py-8 text-center text-sm text-[var(--muted)]">Pro tento dotaz není žádná stránka.</p>}
            </div>
            <p className="border-t border-[var(--border)] px-5 py-3 text-[11px] text-[var(--muted)]">Šipky ↑ ↓ mění výběr · Enter otevře stránku · Esc zavře · Ctrl + K vyvolá hledání. Alt + Shift + 1–8 otevře oblíbenou stránku podle pořadí (mimo formuláře a soukromí).</p>
          </section>
        </div>
      ) : null}
    </div>
    <section data-finance-privacy-curtain="" aria-label="Režim soukromí" className="flex min-h-screen items-center justify-center px-5 py-12">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--accent)]/25 bg-[var(--accent)]/10 text-[var(--accent)]">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 4 6v5c0 5 3.2 8.3 8 10 4.8-1.7 8-5 8-10V6l-8-3Z"/><path d="m9 12 2 2 4-4"/></svg>
        </div>
        <p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">FinanceOS{preview ? " Preview" : ""} · Soukromí</p>
        <h1 className="mt-3 text-2xl font-semibold">Pracovní plocha je zakrytá</h1>
        <p className="mt-3 text-sm leading-6 text-[var(--muted)]">Obsah aplikace je dočasně skrytý. Clona není zámek ani šifrování; data zůstávají dostupná v prohlížeči a API.</p>
        <button ref={curtainButtonRef} type="button" onClick={closeCurtain} className="finance-action mt-6">Odkrýt pracovní plochu</button>
      </div>
    </section>
    </>
  );
}
