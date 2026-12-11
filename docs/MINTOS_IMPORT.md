# Mintos native statement import

FinanceOS supports the Czech Mintos **Account Statement CSV** format directly.

## Native columns

The importer auto-detects:

- `Date`
- `ID transakce:`
- `Detaily`
- `Obrat`
- `Balance`
- `Měna`
- `Typ platby`

Multiple statement files may be selected at once. FinanceOS orders them by the
first statement date, preserves the row order within each source file, and
deduplicates overlapping exports by Mintos transaction ID.

## Completeness validation

For native statements FinanceOS verifies the wallet balance identity row by row:

`previous Balance + Obrat = next Balance`

A zero opening wallet balance proves only the opening cash amount. It cannot
establish that no investments existed before the first uploaded row.

Complete lifetime reconstruction requires the explicit **complete history from
account opening** declaration, a continuous native statement starting with zero
cash, recognized movement types, and identifiable principal movements compatible
with zero opening investments. An interest-only statement without the original
investment cannot qualify. A complete account funded by a cashback promotion can
qualify; the presence of a deposit alone is never evidence of account inception.

A broken balance chain aborts the import. Without supported lifetime evidence,
the history remains partial and a **Current total value** override is required.
The manually supplied current total is kept separate from history completeness.
A balance-only update atomically replaces the current account total and clears
unsupported current positions. Invested value is marked unclassified, while the
existing transaction ledger, asset identities and historical snapshots remain.
Partial statements retain their transactions and audit details but do not
generate current positions or verified historical portfolio snapshots from
unknown opening principal. Their invested value remains unclassified.

Older imports that inferred lifetime coverage from zero opening cash are
downgraded to partial evidence on startup. Their stored balances, holdings,
transactions and raw statement details are preserved; their unsupported verified
snapshot and complete profit claims are removed. A new complete confirmed import
can replace that estimate with reconstructed evidence.

## Transaction semantics

The current Czech Mintos transaction types are mapped as follows:

- `Vklady` → external deposit
- `Výběr` / `Výběry` → external withdrawal
- `Investice` → internal cash-to-principal transfer
- `Transakce na Sekundárním trhu` → internal principal movement; sign decides purchase vs return/sale
- `Obdržená jistina` → principal return
- `Jistina obdržená při odkupu úvěru` → principal return
- `Převod do investic do dluhopisů` → internal bond principal investment
- `Převod z investic do dluhopisů` → bond principal return
- `Obdržený úrok` → interest
- `Úrok obdržený při odkupu úvěru` → interest
- `Zpožděné výnos z úroku při odkoupení zpět` → interest
- `Obdržené poplatky z prodlení` → interest / compensation
- `Úrok obdržený z plateb ve zpracování` → interest
- `Cashback bonus` → other investment income
- `Srážková daň` → withholding tax
- `Mintos Core fee` → fee
- `Poplatek za neaktivitu` → fee

Unknown future native transaction types are preserved and surfaced in the import
audit instead of being silently treated as a known category.

## Portfolio reconstruction

When the lifetime history is complete FinanceOS reconstructs:

- current wallet cash from the final Mintos `Balance`,
- principal outstanding per ISIN,
- current book-value holdings for active Notes and bonds,
- realized interest / bonus income,
- withholding tax,
- Mintos Core and inactivity fees,
- realized P/L,
- daily historical book value in CZK using historical CNB FX.

The statement's `ISIN` is the stable asset identity. Individual loan IDs remain
in the transaction audit metadata.

The reconstructed Mintos value is a **book-value reconstruction from the account
statement**. If Mintos UI shows a materially different current total because of
provider-specific valuation, pending amounts or another component not represented
by the transaction ledger, the user can provide a current-value override. The
underlying transaction history remains unchanged.

## Re-import behavior

The import form atomically replaces the previous Mintos transactions, holdings,
assets and snapshots with the uploaded set. Re-importing newer overlapping full
statement files therefore does not accumulate duplicates or stale holdings.
A partial replacement keeps the uploaded period and the supplied current total;
it does not preserve unuploaded history or infer missing current positions.

If validation or persistence fails, the old Mintos state remains intact.
