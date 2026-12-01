# Czech securities tax reference – preliminary evidence layer

Reviewed 2026-12-01. This is a deliberately narrow reference, not tax advice or a tax engine.

- [Act 586/1992, version 2025-10-01](https://e-sbirka.gov.cz/sb/1992/586/2025-10-01), section 4.
- [Act 586/1992, 2026-08-01 text](https://e-sbirka.gov.cz/sb/1992/586?odkazId=26742645), section 4.
- [Financial Administration, 2026 changes (2026-01-05)](https://financnisprava.gov.cz/cs/financni-sprava/media-a-verejnost/tiskove-zpravy-gfr/tiskove-zpravy-2026/danove-novinky-pro-rok-2026).

Reference snapshots: ordinary securities, 2025 and 2026 only. General annual proceeds threshold CZK 100,000, ordinary holding period exceeding three years. In 2025 a shared CZK 40 million limit applied to specified time-test-exempt transfers; from 2026 the securities/business-share limit is removed, whereas the cryptoasset limit remains. Do not model this as an independent securities-only allowance in 2025.

The UI compares recorded calendar dates to a three-year anniversary, not legal acquisition/disposal dates. The exact anniversary is manual review; the Feb 29 boundary is conservatively reserved for manual review. Counts are matched lot fragments, not unique securities or monetary shares.

No exemption or liability conclusion is produced. Before implementing one: verify all effective versions and transitional provisions (including 2025 combined limit and valuation rules); legal nature of each security including fractional rights, special instruments and employee options; residence and business assets; actual acquisition/disposal and inheritance/corporate actions; full taxpayer-level gross proceeds including external accounts and statutory FX methodology; notification obligations, deductible costs and taxpayer-wide rules. Ledger cash amounts can be net or reconstructed and cannot be substituted for gross proceeds. Obtain Czech tax professional review. Never infer 2024/2027+ rules from these snapshots.

The current data reader cannot establish opening balance completeness, or verify corporate actions. No tax reporting/export is certified by this change.

## Gross trade evidence (V4)
Trading 212 [historical orders schema](https://docs.trading212.com/api/historical-events/orders_1) distinguishes fill price/quantity, instrument currency, wallet net value and fill type. We reconstruct only a candidate trade notional for explicit TRADE sell fills, never wallet net value or inferred price/currency. Native currencies stay separate; price-unit and legal gross proceeds confirmation remain necessary. The value test is not evaluated. Duplicate fill IDs within the same account invalidate candidates; the check covers the selected year's in-scope records only. Raw corporate-action fill types are a known import risk: existing importer may classify them as buy/sell. FIFO reader now vetoes explicitly non-TRADE Trading 212 raw fills, without rewriting historical transactions. Missing raw data still cannot certify a trade. Full source and tax review required.

## Dividend distribution evidence (V5)
[Trading 212 paid-out dividend schema](https://docs.trading212.com/api/historical-events/dividends) specifies account-primary-currency amount and gross amount per share in instrument currency. Distribution types include non-dividend categories. Only four explicit ordinary-dividend source labels are included in candidate totals, without legal classification. Quantity × gross-per-share requires agreeing explicit ticker/instrument currency and ticker, reference and paidOn date. Account amount is not declared net; separate ledger withholding entries retain signs and are never linked or subtracted. No deduction, source-country inference, statutory FX or foreign-tax credit. Duplicate reference check scoped to the selected account/year. Existing import and monthly reporting classifications remain unchanged pending separate repair. ISIN displayed only as identifier.

## Separate crypto evidence (V6)
No securities rule references are applied to crypto FIFO. Strict Kraken fiat-pair allowlist and matching source side, amount, volume, timestamp and explicit zero margin; unsupported trade vetoes account because quote-side inventory may be missing. Transfers, staking and other quantity events veto the asset group, including recorded owned/internal transfers; no carry of basis. Recorded CZK only, fees not separately adjusted. No cross-wallet matching, taxable-event determination, crypto-specific exemptions, swaps, ownership or completeness certification. Kraken importer skips trade ledger legs and can infer USD on missing pair metadata; fix and reconcile before tax use. Separate on-demand read and capped details, all counts before cap.

## Tax evidence export (V7)
Versioned JSON, selected calendar year through as-of, all four evidence readers executed within one SQLite savepoint/read snapshot, no UI truncation, all matched lot fragments. Fail closed if result counts disagree. No raw payloads, wallet addresses or secrets intentionally projected. Financial identifiers, account names and amounts remain sensitive. This is not a full inventory of unsold lots, statutory return, complete taxpayer history, or certified tax basis. No FX or legal determination added. Normal UI endpoints remain capped; export is synchronous and may consume more memory for very large histories.
