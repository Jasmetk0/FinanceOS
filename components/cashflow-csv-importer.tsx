"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { parseCashFlowCsvDate, cashFlowDateInterpretationChanged, type CashFlowDateOrder } from "@/lib/shared/cashflow-csv-date";

type CsvData = {
  headers: string[];
  rows: string[][];
};

function delimiterFor(line: string) {
  const choices = [",", ";", "\t"];
  return choices
    .map((value) => ({ value, count: line.split(value).length - 1 }))
    .sort((a, b) => b.count - a.count)[0]?.value || ",";
}

function parseCsv(text: string): CsvData {
  const source = text.replace(/^\uFEFF/, "");
  const delimiter = delimiterFor(source.split(/\r?\n/, 1)[0] || "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];

    if (char === '"') {
      if (quoted && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }

    if (!quoted && char === delimiter) {
      row.push(cell.trim());
      cell = "";
      continue;
    }

    if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell.trim());
      cell = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
      continue;
    }

    cell += char;
  }

  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);

  if (rows.length < 2) {
    throw new Error("CSV musí obsahovat hlavičku a alespoň jeden datový řádek.");
  }

  return {
    headers: rows[0],
    rows: rows.slice(1),
  };
}

function normalized(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

function autoColumn(headers: string[], aliases: string[]) {
  const wanted = aliases.map(normalized);

  return (
    headers.find((header) => {
      const value = normalized(header);
      return wanted.some(
        (alias) =>
          value === alias ||
          value.includes(alias) ||
          alias.includes(value),
      );
    }) || ""
  );
}

function parseAmount(value: string) {
  const compact = value
    .trim()
    .replace(/\s/g, "")
    .replace(/[^0-9,().-]/g, "");

  if (!compact) return Number.NaN;

  const negativeByParentheses =
    compact.startsWith("(") && compact.endsWith(")");
  const clean = compact.replace(/[()]/g, "");
  const comma = clean.lastIndexOf(",");
  const dot = clean.lastIndexOf(".");
  const parsed = Number(
    comma > dot
      ? clean.replace(/\./g, "").replace(",", ".")
      : clean.replace(/,/g, ""),
  );

  return negativeByParentheses ? -Math.abs(parsed) : parsed;
}


export function CashFlowCsvImporter() {
  const router = useRouter();
  const inFlight = useRef(false);
  const formRevision = useRef(0);
  const [importSource, setImportSource] = useState("");
  const [legacyConflict, setLegacyConflict] = useState<{ serializedPayload: string; matches: number } | null>(null);
  const [csv, setCsv] = useState<CsvData | null>(null);
  const [filename, setFilename] = useState("");
  const [dateColumn, setDateColumn] = useState("");
  const [dateOrder, setDateOrder] = useState<CashFlowDateOrder>("day-first");
  const [amountColumn, setAmountColumn] = useState("");
  const [currencyColumn, setCurrencyColumn] = useState("");
  const [descriptionColumn, setDescriptionColumn] = useState("");
  const [categoryColumn, setCategoryColumn] = useState("");
  const [sourceColumn, setSourceColumn] = useState("");
  const [kindColumn, setKindColumn] = useState("");
  const [idColumn, setIdColumn] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [messageKind, setMessageKind] = useState<"success" | "error" | null>(null);

  async function load(file: File) {
    if (inFlight.current) return;
    setReading(true);
    setMessage(null);
    setMessageKind(null);
    try {
      const parsed = parseCsv(await file.text());
      setCsv(parsed);
      setFilename(file.name);
      setDateColumn(
        autoColumn(parsed.headers, [
          "date",
          "transaction date",
          "booking date",
          "datum",
          "datum zaúčtování",
        ]),
      );
      setAmountColumn(
        autoColumn(parsed.headers, [
          "amount",
          "transaction amount",
          "částka",
          "castka",
          "value",
          "obrat",
        ]),
      );
      setCurrencyColumn(
        autoColumn(parsed.headers, ["currency", "ccy", "měna", "mena"]),
      );
      setDescriptionColumn(
        autoColumn(parsed.headers, [
          "description",
          "message",
          "details",
          "note",
          "poznámka",
          "poznamka",
          "popis",
        ]),
      );
      setCategoryColumn(
        autoColumn(parsed.headers, ["category", "kategorie"]),
      );
      setSourceColumn(
        autoColumn(parsed.headers, ["source", "merchant", "counterparty", "protistrana"]),
      );
      setKindColumn(
        autoColumn(parsed.headers, ["kind", "financeos kind", "transaction kind"]),
      );
      setIdColumn(
        autoColumn(parsed.headers, [
          "id",
          "transaction id",
          "reference",
          "reference id",
        ]),
      );
      setMessage(null);
    } catch (error) {
      setCsv(null);
      setFilename("");
      setMessage(error instanceof Error ? error.message : String(error));
      setMessageKind("error");
    } finally {
      setReading(false);
    }
  }

  async function submit(form: HTMLFormElement) {
    if (inFlight.current || reading) return;
    if (!csv || !dateColumn || !amountColumn) {
      setMessage("Vyber CSV a namapuj minimálně datum a částku.");
      setMessageKind("error");
      return;
    }

    const normalizedImportSource = importSource.trim();
    if (!normalizedImportSource) {
      setMessage("Vyplň účet nebo zdroj importu, který budeš používat pro všechny jeho výpisy.");
      setMessageKind("error");
      return;
    }

    const formData = new FormData(form);
    const defaultCurrency = String(
      formData.get("defaultCurrency") || "CZK",
    ).toUpperCase();
    const defaultSource = String(
      formData.get("defaultSource") || "CSV import",
    ).trim();
    const positiveKind = String(
      formData.get("positiveKind") || "income",
    );
    const negativeKind = String(
      formData.get("negativeKind") || "expense",
    );

    const index = (column: string) =>
      column ? csv.headers.indexOf(column) : -1;

    const dateIndex = index(dateColumn);
    const amountIndex = index(amountColumn);
    const currencyIndex = index(currencyColumn);
    const descriptionIndex = index(descriptionColumn);
    const categoryIndex = index(categoryColumn);
    const sourceIndex = index(sourceColumn);
    const kindIndex = index(kindColumn);
    const idIndex = index(idColumn);

    const mappedRows = csv.rows
      .map((row) => ({
        externalId: idIndex >= 0 ? row[idIndex] : undefined,
        occurredAt: parseCashFlowCsvDate(String(row[dateIndex] || ""), dateOrder),
        amount: parseAmount(String(row[amountIndex] || "")),
        currency:
          currencyIndex >= 0
            ? String(row[currencyIndex] || defaultCurrency).toUpperCase()
            : defaultCurrency,
        description:
          descriptionIndex >= 0
            ? String(row[descriptionIndex] || "")
            : undefined,
        category:
          categoryIndex >= 0 ? String(row[categoryIndex] || "") : undefined,
        sourceLabel:
          sourceIndex >= 0
            ? String(row[sourceIndex] || defaultSource)
            : defaultSource,
        kind: kindIndex >= 0 ? String(row[kindIndex] || "") : undefined,
      }));
    const rows = mappedRows.filter(
      (row) =>
        row.occurredAt &&
        Number.isFinite(row.amount) &&
        row.amount !== 0 &&
        row.currency,
    );
    const omittedRows = mappedRows.length - rows.length;

    if (!rows.length) {
      setMessage("Z CSV se nepodařilo vytvořit žádný platný cash-flow řádek.");
      setMessageKind("error");
      return;
    }
    if (omittedRows > 0 && !window.confirm(
      "Z " + csv.rows.length + " řádků bude importováno pouze " + rows.length +
      ". " + omittedRows + " řádků má neplatné datum, neplatnou či nulovou částku nebo chybějící povinná data a bude vynecháno. Pokračovat?",
    )) {
      setMessage("Import zrušen. Zkontroluj mapování sloupců a problematické řádky.");
      setMessageKind("error");
      return;
    }

    await sendImport(JSON.stringify({
      importSource: normalizedImportSource,
      defaultCurrency,
      positiveKind,
      negativeKind,
      rows,
    }));
  }

  async function sendImport(serializedPayload: string, legacyMatchAction?: "adopt" | "keep") {
    if (inFlight.current || reading) return;
    const revision = formRevision.current;
    inFlight.current = true;
    setLegacyConflict(null);
    setBusy(true);
    setMessage(null);
    setMessageKind(null);

    try {
      const response = await fetch("/api/import/cashflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: legacyMatchAction
          ? JSON.stringify({ ...JSON.parse(serializedPayload), legacyMatchAction })
          : serializedPayload,
      });

      const payload = (await response.json()) as {
        result?: { imported: number; skipped: number; legacyAdopted?: number };
        error?: string;
        code?: string;
        legacyMatches?: number;
      };

      if (response.status === 409 && payload.code === "CASHFLOW_LEGACY_SOURCE_REQUIRED" &&
          typeof payload.legacyMatches === "number" && Number.isFinite(payload.legacyMatches) && payload.legacyMatches > 0) {
        if (revision !== formRevision.current) {
          throw new Error("Nastavení se během kontroly změnilo. Zkontroluj ho a spusť import znovu.");
        }
        setLegacyConflict({ serializedPayload, matches: payload.legacyMatches });
        throw new Error("Starší shodné záznamy nemají přiřazený účet importu. Než se cokoli zapíše, urči, ke kterému účtu patří.");
      }
      if (!response.ok) {
        throw new Error(payload.error || "Cash-flow import selhal.");
      }

      setMessageKind("success");
      setMessage(
        "Importováno " +
          String(payload.result?.imported ?? JSON.parse(serializedPayload).rows.length) +
          " řádků" +
          (payload.result?.skipped
            ? ", přeskočeno " + String(payload.result.skipped)
            : "") +
          (payload.result?.legacyAdopted ? ", přiřazeno " + String(payload.result.legacyAdopted) + " starších záznamů" : "") +
          ".",
      );
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
      setMessageKind("error");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const sourceDates = csv && dateColumn
    ? csv.rows.map(row => String(row[csv.headers.indexOf(dateColumn)] || "")) : [];
  const changedDateCount = sourceDates.filter(value => cashFlowDateInterpretationChanged(value, dateOrder)).length;
  const dateExample = sourceDates[0] ? parseCashFlowCsvDate(sourceDates[0], dateOrder) : null;

  const selectors = csv
    ? [
        ["Date *", dateColumn, setDateColumn],
        ["Amount *", amountColumn, setAmountColumn],
        ["Currency", currencyColumn, setCurrencyColumn],
        ["Description", descriptionColumn, setDescriptionColumn],
        ["Category", categoryColumn, setCategoryColumn],
        ["Source", sourceColumn, setSourceColumn],
        ["Kind", kindColumn, setKindColumn],
        ["External ID", idColumn, setIdColumn],
      ] as const
    : [];

  return (
    <article>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="text-[14px] font-semibold">Import historie peněžních toků</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-[var(--muted)]">
            Importuj bankovní nebo vlastní CSV historii. U kladných i záporných
            částek si zvolíš výchozí typ; interní převody tak nemusíš omylem
            počítat jako příjem nebo výdaj. Import mění cash-flow historii, ne
            aktuální bankovní zůstatek v net worth.
          </p>
        </div>
        <span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] uppercase tracking-wider text-[var(--muted)]">
          CSV se znaménkem částky
        </span>
      </div>

      <form
        aria-busy={busy || reading}
        className="mt-5 space-y-4"
        onChange={() => {
          formRevision.current += 1;
          setLegacyConflict(null);
          setMessage(null);
          setMessageKind(null);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <div>
          <label htmlFor="cashflow-import-source" className="text-xs text-[var(--muted)]">Účet / zdroj importu</label>
          <input id="cashflow-import-source" name="importSource" required value={importSource}
            onChange={event => setImportSource(event.target.value)} disabled={busy || reading}
            placeholder="Fio – osobní CZK" aria-describedby="cashflow-import-source-hint"
            className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--panel-soft)] px-3 py-2.5 text-sm" />
          <p id="cashflow-import-source-hint" className="mt-1.5 text-xs leading-5 text-[var(--muted)]">
            Pro všechny výpisy stejného bankovního účtu používej stejný název. Jinému účtu dej jiný název.
            Tento údaj je oddělený od zdroje nebo obchodníka uvedeného u jednotlivých plateb.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label>
            <span className="text-xs text-[var(--muted)]">Výchozí měna</span>
            <input
              name="defaultCurrency"
              defaultValue="CZK"
              required
              className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--panel-soft)] px-3 py-2.5 text-sm uppercase"
            />
          </label>
          <label>
            <span className="text-xs text-[var(--muted)]">Výchozí zdroj</span>
            <input
              name="defaultSource"
              defaultValue="Bank CSV"
              className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--panel-soft)] px-3 py-2.5 text-sm"
            />
          </label>
          <label>
            <span className="text-xs text-[var(--muted)]">Kladné částky</span>
            <select
              name="positiveKind"
              defaultValue="income"
              className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--panel-soft)] px-3 py-2.5 text-sm"
            >
              <option value="income">Příjem</option>
              <option value="gift">Dar</option>
              <option value="interest">Úrok</option>
              <option value="deposit">Externí vklad</option>
              <option value="transfer">Interní převod</option>
              <option value="adjustment">Úprava</option>
            </select>
          </label>
          <label>
            <span className="text-xs text-[var(--muted)]">Záporné částky</span>
            <select
              name="negativeKind"
              defaultValue="expense"
              className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--panel-soft)] px-3 py-2.5 text-sm"
            >
              <option value="expense">Výdaj</option>
              <option value="fee">Poplatek</option>
              <option value="withdrawal">Externí výběr</option>
              <option value="transfer">Internal transfer</option>
              <option value="adjustment">Adjustment</option>
            </select>
          </label>
        </div>

        <label className="block rounded-2xl border border-dashed border-white/12 bg-white/[0.015] p-5 text-center">
          <span className="block text-sm font-medium">
            {filename || "Vyber cash-flow CSV"}
          </span>
          <span className="mt-1 block text-xs text-[var(--muted)]">
            čárka / středník / tab · signed amount column
          </span>
          <input
            type="file"
            disabled={busy || reading}
            accept=".csv,text/csv,text/plain"
            className="mt-4 block w-full text-xs text-[var(--muted)]"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void load(file);
            }}
          />
        </label>

        <label className="block text-xs text-[var(--muted)]">
          Pořadí dne a měsíce v CSV (ISO rok-měsíc-den se nemění)
          <select value={dateOrder} disabled={busy || reading}
            onChange={event => setDateOrder(event.target.value as CashFlowDateOrder)}
            className="finance-field mt-1.5 block w-full sm:max-w-sm">
            <option value="day-first">Den / měsíc / rok · 1.2.2026 je 1. února</option>
            <option value="month-first">Měsíc / den / rok · 1/2/2026 je 2. ledna</option>
          </select>
          {sourceDates.length ? <span className="mt-1 block">
            První datum: {sourceDates[0]} → {dateExample ? new Date(dateExample).toLocaleString("cs-CZ") : "neplatné, bude vynecháno"}
          </span> : null}
        </label>
        {changedDateCount > 0 ? <p role="alert" className="rounded-xl border border-[var(--warning)]/25 p-3 text-xs leading-5 text-[var(--warning)]">
          Zvolené pořadí opravuje automatické čtení u {changedDateCount} dat. Zkontroluj ukázku.
          Pokud už byl tento soubor importován s chybným datem a bez externích ID, opakovaný import staré záznamy automaticky neopraví a může přidat další řádky.
        </p> : null}
        <p role="status" aria-live="polite" className="rounded-xl border border-[var(--border)] bg-white/[.018] p-3 text-[11px] leading-5 text-[var(--muted)]">
          {reading ? "Načítám a rozpoznávám CSV soubor…" : csv
            ? filename + " · " + csv.rows.length.toLocaleString("cs-CZ") + " načtených řádků · " +
              ((!dateColumn || !amountColumn) ? "zkontroluj mapování povinných sloupců" : "připraveno ke kontrole")
            : "Krok 1/2 · Vyber CSV, potom zkontroluj mapování a náhled před importem."}
        </p>
        <p className="text-[11px] leading-5 text-[var(--muted)]">
          Interní přesun mezi vlastními účty označ jako interní převod, nikoli příjem či externí vklad.
          Pokud soubor obsahuje neplatná data nebo neplatné či nulové částky, FinanceOS tě před vynecháním řádků požádá o potvrzení.
        </p>
        {csv ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {selectors.map(([label, value, setter]) => (
                <label key={label}>
                  <span className="text-xs text-[var(--muted)]">{label}</span>
                  <select
                    value={value}
                    onChange={(event) => setter(event.target.value)}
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
              ))}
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
              Načteno {csv.rows.length.toLocaleString("cs-CZ")} řádků. Při stejném účtu / zdroji importu
              a stejném mapování opakovaný import stejného souboru nevytváří duplicity.
            </p>
          </>
        ) : null}

        {message ? (
          <p role={messageKind === "error" ? "alert" : "status"} aria-live="polite"
            className={["rounded-xl border p-3 text-xs leading-5",
              messageKind === "error" ? "border-[var(--danger)]/25 bg-[var(--danger)]/[.04] text-[var(--danger)]"
              : "border-[var(--accent)]/20 bg-[var(--accent)]/[.045] text-[var(--accent)]",
            ].join(" ")}>
            {message}
          </p>
        ) : null}

        {legacyConflict ? (
          <div className="rounded-xl border border-[var(--warning)]/25 p-3 text-xs leading-5">
            <p className="font-semibold">Shodné starší záznamy: {legacyConflict.matches.toLocaleString("cs-CZ")}</p>
            <p className="mt-1 text-[var(--muted)]">Patří tyto starší platby ke stejnému účtu jako právě importovaný výpis?</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={busy || reading} className="finance-action"
                onClick={() => void sendImport(legacyConflict.serializedPayload, "adopt")}>
                Patří ke stejnému účtu – přiřadit bez duplicit
              </button>
              <button type="button" disabled={busy || reading} className="finance-action"
                onClick={() => void sendImport(legacyConflict.serializedPayload, "keep")}>
                Patří k jinému účtu – zachovat a vytvořit samostatně
              </button>
            </div>
          </div>
        ) : null}

        <button
          type="submit"
          disabled={!csv || !importSource.trim() || busy || reading}
          className="finance-action finance-action-primary !min-h-10 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {reading ? "Načítám CSV…" : busy ? "Importuji…" : "Importovat peněžní toky"}
        </button>
      </form>
    </article>
  );
}
