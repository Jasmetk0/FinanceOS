"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { parseHistoricalPriceCsvDate } from "@/lib/shared/historical-price-date";
import { parseHistoricalPriceCsvClose, type PriceDecimalSeparator } from "@/lib/shared/historical-price-import";
import { parseHistoricalPriceCsv, autoHistoricalPriceColumn, historicalPriceColumnIndices, MAX_HISTORICAL_PRICE_CSV_SIZE, type HistoricalPriceCsv } from "@/lib/shared/historical-price-csv";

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

  const selectedAsset = assets.find((asset) => asset.id === assetId);

  async function load(file: File) {
    try {
      if (file.size > MAX_HISTORICAL_PRICE_CSV_SIZE) throw new Error("CSV překračuje limit 8 MiB.");
      const parsed = parseHistoricalPriceCsv(await file.text());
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
      setCsv(null);
      setFilename("");
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }

  async function submit(form: HTMLFormElement) {
    if (busy) return;
    if (!csv || !selectedAsset || !dateColumn || !closeColumn) {
      setMessage("Vyber asset, CSV a namapuj Date + Close.");
      return;
    }

    const data = new FormData(form);
    const defaultCurrency = String(
      data.get("defaultCurrency") || selectedAsset?.currency || "USD",
    ).trim();
    const source = String(data.get("source") || filename || "CSV import").trim();

    const columns = historicalPriceColumnIndices(csv.headers, dateColumn, closeColumn, currencyColumn);
    if (!columns) {
      setMessage("Datum, cena a volitelná měna musí být odlišné existující sloupce.");
      return;
    }
    const {dateIndex,closeIndex,currencyIndex}=columns;

    const rows = csv.rows
      .map((row) => ({
        date: parseHistoricalPriceCsvDate(String(row[dateIndex] || "")),
        close: parseHistoricalPriceCsvClose(String(row[closeIndex] || ""), decimalSeparator),
        currency:
          currencyIndex >= 0
            ? String(row[currencyIndex] || defaultCurrency).trim()
            : defaultCurrency,
      }))
      .filter(
        (row) =>
          row.date &&
          Number.isFinite(row.close) &&
          row.close > 0 &&
          row.currency,
      );

    const clientSkipped = csv.rows.length - rows.length;
    if (!rows.length) {
      setMessage("Z CSV se nepodařilo vytvořit žádný platný cenový řádek.");
      return;
    }

    setBusy(true);
    setMessage(null);

    try {
      const response = await fetch("/api/import/prices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assetId,
          defaultCurrency,
          source,
          rows,
        }),
      });

      const payload = (await response.json()) as {
        result?: {
          symbol: string;
          imported: number;
          skipped: number;
          duplicates: number;
          missingFx: number;
        };
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error || "Historical price import selhal.");
      }

      setMessage(
        "Uloženo " +
          String(payload.result?.imported ?? rows.length) +
          " cen pro " +
          String(payload.result?.symbol || selectedAsset?.symbol || "asset") +
          (clientSkipped + (payload.result?.skipped ?? 0) > 0
            ? ", přeskočeno " + String(clientSkipped + (payload.result?.skipped ?? 0))
            : "") +
          (payload.result?.duplicates ? " (z toho shodné duplicity: " + payload.result.duplicates + ")" : "") +
          (payload.result?.missingFx ? ". Bez použitelného kurzu do CZK: " + payload.result.missingFx : "") +
          ".",
      );
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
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
        onSubmit={(event) => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <div className="grid gap-3 lg:grid-cols-3">
          <label>
            <span className="text-xs text-[var(--muted)]">Asset</span>
            <select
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
              Načteno {csv.rows.length.toLocaleString("cs-CZ")} řádků, oddělovač {csv.delimiter === "\t" ? "tabulátor" : csv.delimiter}. Shodné duplicity se započtou jen jednou, rozdílné ceny nebo měny stejného dne zastaví celý import. Platné datum se při samostatném dalším importu aktualizuje.
            </p>
          </>
        ) : null}

        {message ? (
          <p className="rounded-xl border border-[var(--border)] bg-white/[.025] p-3 text-xs leading-5">
            {message}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={!csv || !selectedAsset || busy || !historicalPriceColumnIndices(csv.headers, dateColumn, closeColumn, currencyColumn)}
          className="rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[#07100d] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Importuji…" : "Import historical prices"}
        </button>
      </form>
    </article>
  );
}
