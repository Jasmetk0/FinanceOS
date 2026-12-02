"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { type PriceDecimalSeparator } from "@/lib/shared/historical-price-import";
import { previewHistoricalPriceImport } from "@/lib/shared/historical-price-preview";
import { parseHistoricalPriceCsv, autoHistoricalPriceColumn, historicalPriceColumnIndices, MAX_HISTORICAL_PRICE_CSV_SIZE, type HistoricalPriceCsv } from "@/lib/shared/historical-price-csv";

type StoredPriceReview={fingerprint:string;newCount:number;changedCount:number;unchanged:number;repairableFx:number;examples:{date:string;oldClose:number|null;oldCurrency:string;oldSource:string;newClose:number;newCurrency:string}[]};

export interface PriceImportAsset {
  id: string;
  provider: string;
  externalId: string;
  symbol: string;
  name: string;
  assetClass: string;
  currency: string;
}

export function HistoricalPriceImporter({
  assets,
}: {
  assets: PriceImportAsset[];
}) {
  const router = useRouter();
  const [csv, setCsv] = useState<HistoricalPriceCsv | null>(null);
  const [filename, setFilename] = useState("");
  const [assetId, setAssetId] = useState(assets[0]?.id || "");
  const [dateColumn, setDateColumn] = useState("");
  const [closeColumn, setCloseColumn] = useState("");
  const [currencyColumn, setCurrencyColumn] = useState("");
  const [decimalSeparator, setDecimalSeparator] = useState<PriceDecimalSeparator>(".");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const loadVersion = useRef(0);
  const submitting = useRef(false);
  const [preview, setPreview] = useState<null | {assetId:string;symbol:string;provider:string;source:string;data:ReturnType<typeof previewHistoricalPriceImport>;stored:StoredPriceReview|null}>(null);

  const selectedAsset = assets.find((asset) => asset.id === assetId);

  async function load(file: File) {
    const version=++loadVersion.current;
    setPreview(null);
    setCsv(null);
    setFilename("");
    setLoading(true);
    setMessage(null);
    try {
      if (file.size > MAX_HISTORICAL_PRICE_CSV_SIZE) throw new Error("CSV překračuje limit 8 MiB.");
      const parsed = parseHistoricalPriceCsv(await file.text());
      if(version!==loadVersion.current)return;
      setCsv(parsed);
      setFilename(file.name);
      setDateColumn(
        autoHistoricalPriceColumn(parsed.headers, [
          "date",
          "day",
          "datum",
          "price date",
          "trading date",
        ]),
      );
      setCloseColumn(
        autoHistoricalPriceColumn(parsed.headers, [
          "close",
          "close price",
          "closing price",
          "cena close",
        ]),
      );
      setCurrencyColumn(
        autoHistoricalPriceColumn(parsed.headers, ["currency", "ccy", "měna", "mena"]),
      );
      setMessage(null);
    } catch (error) {
      if(version!==loadVersion.current)return;
      setCsv(null);
      setFilename("");
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      if(version===loadVersion.current)setLoading(false);
    }
  }

  async function review(form: HTMLFormElement) {
    if (busy || loading || submitting.current) return;
    setPreview(null);
    setMessage(null);
    if (!csv || !selectedAsset) {
      setMessage("Vyber instrument a CSV.");
      return;
    }
    const formData = new FormData(form);
    const defaultCurrency=String(formData.get("defaultCurrency") ?? "").trim();
    const source=String(formData.get("source") || filename || "CSV import").trim() || "CSV import";
    submitting.current=true;
    setBusy(true);
    try {
      const data=previewHistoricalPriceImport(csv,{dateColumn,closeColumn,currencyColumn,decimalSeparator,defaultCurrency});
      let stored:StoredPriceReview|null=null;
      if(data.unique){
        const response=await fetch("/api/import/prices",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"review",assetId:selectedAsset.id,source,defaultCurrency:data.defaultCurrency,rows:data.rows})});
        const payload=await response.json() as {review?:StoredPriceReview;error?:string};
        if(!response.ok||!payload.review||typeof payload.review.fingerprint!=="string"||payload.review.newCount+payload.review.changedCount+payload.review.unchanged!==data.unique)throw new Error(payload.error||"Kontrola uložených cen selhala.");
        stored=payload.review;
      }
      setPreview({assetId:selectedAsset.id,symbol:selectedAsset.symbol,provider:selectedAsset.provider,source,data,stored});
    } catch(error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {submitting.current=false;setBusy(false);}
  }

  async function confirmImport(overwrite:boolean,repairMissingFx=false) {
    if (!preview?.stored || (!preview.stored.newCount&&(!overwrite||!preview.stored.changedCount)&&(!repairMissingFx||!preview.stored.repairableFx)) || loading || submitting.current || selectedAsset?.id!==preview.assetId) return;
    const approved=preview;
    submitting.current=true;
    setPreview(null);
    setBusy(true);
    setMessage(null);

    try {
      const response = await fetch("/api/import/prices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assetId:approved.assetId,
          defaultCurrency:approved.data.defaultCurrency,
          source:approved.source,
          rows:approved.data.rows,
          reviewFingerprint:approved.stored?.fingerprint,
          overwrite,
          repairMissingFx,
        }),
      });

      const payload = (await response.json()) as {
        result?: {
          symbol: string;
          imported: number;
          skipped: number;
          duplicates: number;
          missingFx: number;
          unchanged:number;
          repairedFx:number;
          repairUnavailable:number;
          remainingRepairableFx:number;
          preservedChanged:number;
          protectedMissingFx:number;
          overwritten:number;
        };
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error || "Historical price import selhal.");
      }

      setMessage(
        "Uloženo " +
          String(payload.result?.imported ?? 0) +
          " cen pro " +
          String(payload.result?.symbol || approved.symbol) +
          (approved.data.invalid + (payload.result?.skipped ?? 0) > 0
            ? ", přeskočeno " + String(approved.data.invalid + (payload.result?.skipped ?? 0))
            : "") +
          (payload.result?.duplicates ? " (z toho shodné duplicity: " + payload.result.duplicates + ")" : "") +
          (payload.result?.repairedFx ? ". Doplněné přepočty do CZK: " + payload.result.repairedFx : "") +
          (payload.result?.repairUnavailable ? ". Kurz stále nedostupný: " + payload.result.repairUnavailable : "") +
          (payload.result?.unchanged ? ". Shodné ponechány: " + payload.result.unchanged : "") +
          (payload.result?.preservedChanged ? ". Rozdílné ponechány: " + payload.result.preservedChanged : "") +
          (payload.result?.overwritten ? ". Přepsáno: " + payload.result.overwritten : "") +
          (payload.result?.protectedMissingFx ? ". Nepřepsáno kvůli chybějícímu kurzu: " + payload.result.protectedMissingFx : "") +
          (payload.result?.missingFx ? ". Bez použitelného kurzu do CZK: " + payload.result.missingFx : "") +
          ".",
      );
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      submitting.current=false;
      setBusy(false);
    }
  }

  if (!assets.length) {
    return (
      <p className="text-sm text-[var(--muted)]">
        Nejdřív synchronizuj nebo importuj investiční účet, aby FinanceOS znal
        assety.
      </p>
    );
  }

  return (
    <article>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="font-semibold">Historical price CSV</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-[var(--muted)]">
            Importuj denní close ceny pro konkrétní asset. FinanceOS je přepočítá
            historickým kurzem ČNB do CZK a použije je pro zpětnou rekonstrukci
            hodnoty držených pozic.
          </p>
        </div>
        <span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] uppercase tracking-wider text-[var(--muted)]">
          Date + Close
        </span>
      </div>

      <form
        className="mt-5 space-y-4"
        onChange={() => {setPreview(null);setMessage(null);}}
        onSubmit={(event) => {
          event.preventDefault();
          void review(event.currentTarget);
        }}
      >
        <fieldset disabled={busy || loading} className="space-y-4 min-w-0">
        <div className="grid gap-3 lg:grid-cols-3">
          <label>
            <span className="text-xs text-[var(--muted)]">Asset</span>
            <select
              aria-label="Asset"
              value={assetId}
              onChange={(event) => setAssetId(event.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--panel-soft)] px-3 py-2.5 text-sm"
            >
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.symbol} · {asset.provider} · {asset.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span className="text-xs text-[var(--muted)]">Default currency</span>
            <input
              name="defaultCurrency"
              key={selectedAsset?.id || "currency"}
              defaultValue={selectedAsset?.currency || "USD"}
              required
              className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--panel-soft)] px-3 py-2.5 text-sm uppercase"
            />
          </label>

          <label>
            <span className="text-xs text-[var(--muted)]">Source label</span>
            <input
              name="source"
              defaultValue="Historical CSV"
              className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--panel-soft)] px-3 py-2.5 text-sm"
            />
          </label>
        </div>

        <label className="block rounded-2xl border border-dashed border-white/12 bg-white/[0.015] p-5 text-center">
          <span className="block text-sm font-medium">
            {filename || "Vyber historical price CSV"}
          </span>
          <span className="mt-1 block text-xs text-[var(--muted)]">
            Datum RRRR-MM-DD nebo D.M.RRRR, Close, volitelně Currency. ISO čas s časovou zónou se převádí na den UTC; nejednoznačná a neplatná data se přeskočí.
          </span>
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            className="mt-4 block w-full text-xs text-[var(--muted)]"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void load(file);
              else {++loadVersion.current;setCsv(null);setFilename("");setPreview(null);setLoading(false);}
            }}
          />
        </label>

        {csv ? (
          <>
            <label className="block">
              <span className="text-xs text-[var(--muted)]">Desetinný oddělovač ceny (bez oddělovače tisíců)</span>
              <select value={decimalSeparator} onChange={(event) => setDecimalSeparator(event.target.value === "," ? "," : ".")} className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--panel-soft)] px-3 py-2.5 text-sm">
                <option value=".">Tečka (1234.56)</option>
                <option value=",">Čárka (1234,56)</option>
              </select>
            </label>
            <p className="text-xs text-[var(--muted)]">Pouze kladné číselné ceny bez měnových symbolů a mezer uvnitř čísla. Pro britské pence použij GBX nebo GBp; GBP znamená libry.</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <label>
                <span className="text-xs text-[var(--muted)]">Date *</span>
                <select
                  value={dateColumn}
                  onChange={(event) => setDateColumn(event.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--panel-soft)] px-3 py-2.5 text-sm"
                >
                  <option value="">— not mapped —</option>
                  {csv.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span className="text-xs text-[var(--muted)]">Close *</span>
                <select
                  value={closeColumn}
                  onChange={(event) => setCloseColumn(event.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--panel-soft)] px-3 py-2.5 text-sm"
                >
                  <option value="">— not mapped —</option>
                  {csv.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span className="text-xs text-[var(--muted)]">Currency</span>
                <select
                  value={currencyColumn}
                  onChange={(event) => setCurrencyColumn(event.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--panel-soft)] px-3 py-2.5 text-sm"
                >
                  <option value="">Use default currency</option>
                  {csv.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-[var(--border)]">
              <table className="min-w-full border-collapse text-left text-xs">
                <thead className="bg-white/[.025] text-[var(--muted)]">
                  <tr>
                    {csv.headers.map((header) => (
                      <th
                        key={header}
                        className="whitespace-nowrap px-3 py-2 font-medium"
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {csv.rows.slice(0, 4).map((row, rowIndex) => (
                    <tr key={rowIndex} className="border-t border-white/6">
                      {csv.headers.map((header, columnIndex) => (
                        <td
                          key={header}
                          className="max-w-[240px] truncate whitespace-nowrap px-3 py-2 text-[var(--muted)]"
                        >
                          {row[columnIndex] || ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-xs text-[var(--muted)]">
              Načteno {csv.rows.length.toLocaleString("cs-CZ")} řádků, oddělovač {csv.delimiter === "\t" ? "tabulátor" : csv.delimiter}. Shodné duplicity se započtou jen jednou, rozdílné ceny nebo měny stejného dne zastaví celý import. Již uložené ceny se standardně ponechají.
            </p>
          </>
        ) : null}

        </fieldset>

        {preview ? (
          <section aria-label="Kontrola importu cen" className="rounded-2xl border border-[var(--border)] p-4 space-y-3">
            <h3 className="font-semibold">Kontrola před uložením</h3>
            <p className="text-sm break-words">{preview.symbol} · {preview.provider} · zdroj: {preview.source}</p>
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              {[["Datové řádky",preview.data.total],["Jedinečné ceny",preview.data.unique],["Neplatné řádky",preview.data.invalid],["Shodné duplicity",preview.data.duplicates]].map(([label,value])=><div key={label} className="rounded-xl bg-[var(--panel-soft)] p-2"><dt className="text-xs text-[var(--muted)]">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
            </dl>
            <p className="text-xs text-[var(--muted)]">Období: {preview.data.firstDate ?? "—"} až {preview.data.lastDate ?? "—"} · měny: {preview.data.currencies.join(", ") || "—"}</p>
            {preview.data.invalid>0?<p className="text-sm">Přeskočí se {preview.data.invalid} neplatných řádků (datum: {preview.data.invalidDates}, cena: {preview.data.invalidPrices}, měna: {preview.data.invalidCurrencies}; důvody se mohou překrývat). První příklady: {preview.data.invalidExamples.map(row=>`${row.record}: ${row.reasons.join(", ")}`).join("; ")}. Čísla označují datové záznamy, nikoli fyzické řádky souboru.</p>:null}
            {preview.data.sample.length>0?<div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr><th>Datum</th><th>Cena</th><th>Měna</th></tr></thead><tbody>{preview.data.sample.map(row=><tr key={row.priceDate}><td>{row.priceDate}</td><td>{String(row.close)}</td><td>{row.currency}</td></tr>)}</tbody></table></div>:null}
            {preview.stored?<div className="space-y-3">
              <p className="text-sm font-semibold">Porovnání s uloženými cenami</p>
              <p className="text-sm">Nové: {preview.stored.newCount} · shodné (ponechány): {preview.stored.unchanged} · rozdílné: {preview.stored.changedCount}</p>
              {preview.stored.repairableFx>0?<p className="text-sm">Z toho {preview.stored.repairableFx} shodných cen nemá přepočet do CZK. Lze jej doplnit bez změny ceny a zdroje.</p>:null}
              {preview.stored.examples.length?<div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr><th>Datum</th><th>Uložená cena / zdroj</th><th>Nová cena</th></tr></thead><tbody>{preview.stored.examples.map(row=><tr key={row.date}><td>{row.date}</td><td>{row.oldClose??"—"} {row.oldCurrency} · {row.oldSource}</td><td>{row.newClose} {row.newCurrency}</td></tr>)}</tbody></table><p className="text-xs text-[var(--muted)]">Prvních nejvýše 10 rozdílných cen.</p></div>:null}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy||!preview.stored.newCount} onClick={()=>void confirmImport(false)} className="rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[#07100d] disabled:opacity-50">Uložit pouze {preview.stored.newCount} nových cen</button>
                {preview.stored.repairableFx>0?<button type="button" disabled={busy} onClick={()=>void confirmImport(false,true)} className="rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-sm">Uložit nové a zkusit doplnit {preview.stored.repairableFx} přepočtů</button>:null}
                {preview.stored.changedCount>0?<button type="button" disabled={busy} onClick={()=>void confirmImport(true)} className="rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-sm">Uložit nové a povolit přepsání {preview.stored.changedCount} rozdílných cen</button>:null}
              </div>
            </div>:null}
            <p className="text-xs text-[var(--muted)]">Kontrola čte místní databázi, neověřuje pravost zdroje ani identitu instrumentu v CSV. Kurzy ČNB se řeší až při uložení; rozdílné ceny bez použitelného kurzu se nepřepíšou. Shodné ceny a zdroje zůstávají beze změny; chybějící přepočet lze výslovně doplnit.</p>
          </section>
        ):null}

        {message ? (
          <p className="rounded-xl border border-[var(--border)] bg-white/[.025] p-3 text-xs leading-5">
            {message}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={!csv || !selectedAsset || busy || loading || !historicalPriceColumnIndices(csv.headers, dateColumn, closeColumn, currencyColumn)}
          className="rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[#07100d] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Zpracovávám…" : loading ? "Načítám CSV…" : "Zkontrolovat import"}
        </button>
      </form>
    </article>
  );
}
