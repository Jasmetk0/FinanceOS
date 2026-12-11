# Verified iShares official workbook contracts

## Enabled sources and observed evidence

The alternative workbook download is enabled for these **seven individually
verified funds**. Every row below refers to the exact retained public issuer
body dated **10 December 2026**, not to a private investment account.

| Fund | ISIN | Product | Source Equity rows | Positive rows returned | Published weight | Returned coverage |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| CSPX / SXR8 | IE00B5BMR087 | 253743 | 504 | 509 | 100.06% | 100.00% |
| IWDA / EUNL | IE00B4L5Y983 | 251882 | 1214 | 1230 | 100.18% | 100.00% |
| ACWI / IUSQ | IE00B6R52259 | 251850 | 1609 | 1648 | 99.85% | 99.85% |
| EIMI | IE00BKM4GZ66 | 264659 | 2814 | 2845 | 98.35% | 98.35% |
| WSML | IE00BF4RFH31 | 296576 | 3565 | 3582 | 100.15% | 100.00% |
| India / NDIA | IE00BZCQB185 | 297617 | 168 | 172 | 100.03% | 100.00% |
| CNDX / SXRV | IE00B53SZB19 | 253741 | 101 | 107 | 100.00% | 100.00% |

The original CSV remains the first request. Its observed HTTP 400 response may
use only the exact official download URL stored for that ISIN and product.
The source list does not synthesize or discover URLs at runtime.

The [official CSPX page](https://www.ishares.com/uk/individual/en/products/253743/ishares-core-sp-500-ucits-etf-usd-acc-fund)
advertises its BlackRock get-fund-document download. The corresponding download
was also individually followed on each of the other nine official product
pages. Actual source URLs, identities and body hashes are recorded in the
[bounded public download report](https://github.com/Jasmetk0/FinanceOS/actions/runs/48860273692).
That run made one bounded request per additional advertised workbook; subsequent
inspection and validation reused those exact retained bytes without more
issuer requests.

For CSPX, both the retained original response and an independent request
through the actual production adapter returned HTTP 200,
application/vnd.ms-excel, 2,147,721 bytes and SHA-256
742490234871f38bd5a4f0f9e6b014c32cdac5fa522768a5ff738ec1054d89e3.
The primary CSV returned HTTP 400. The workbook parser returned 509 positive
positions, including 504 stock rows, with 100% returned coverage.

The [final retained-body replay](https://github.com/Jasmetk0/FinanceOS/actions/runs/48866373849/job/150270676564)
verified source commit `0bea714ca134bf9c03e3ba233506e0918f26775c`.
It passed **69 targeted Node regressions**, Next type generation, TypeScript and
changed-file lint. The production reader and financial validator then accepted
all seven enabled funds and rejected the three excluded funds from the same
ten exact public bodies. The seven enabled funds also passed the actual
production adapter path using those retained response bytes and an HTTP 400
primary CSV response. This last run made **zero issuer network requests**.
Its aggregate report is retained in
[artifact 16565303966](https://github.com/Jasmetk0/FinanceOS/actions/runs/48866373849/artifacts/16565303966).

**ACWI retains 99.85% coverage and 0.15% uncovered; EIMI retains 98.35% coverage
and 1.65% uncovered.** Published weights are not automatically normalized
upward to 100%. The diagnostic health threshold is 98%, so a healthy source
can still have a disclosed uncovered remainder. Cash, funds and other
non-stock positions remain separate from equity look-through; total coverage
is not the same as stock coverage.

## Sources retained but not activated

| Fund | Recorded limitation | Result |
| --- | --- | --- |
| IUS3 / IE00B2QWCY14 | The source explicitly discloses some CFD holdings without distinguishing the affected Equity rows. It also has negative/positive market value of approximately 0.475641%, above the existing 0.1% bound. | No workbook alternative enabled. |
| SEMI / IE000I8KRLL9 | Negative/positive market value is approximately 0.910186%, above the existing 0.1% bound. | The strict financial parser rejects the retained body. |
| INRG / IE00B1XNHC34 | The source explicitly discloses some CFD holdings while all Equity rows have Type=EQUITY, so the affected economic positions cannot be distinguished. | Its differing CFD disclaimer is not accepted as an ordinary holdings footer; no alternative enabled. |

These are limits of the recorded evidence and supported financial model, not a
claim that the issuer can never publish a usable source. New approval requires
new explicit evidence. A successful HTTP request alone is insufficient.

## Observed workbook and schema boundary

The file is **SpreadsheetML ss:Workbook**, not ZIP-based OOXML XLSX. It contains
Fund Header, Key Facts, Portfolio Characteristics, Holdings and other sheets.
The full Holdings table begins with "All", has its own as-of date and exactly
one of the two individually configured headers:

- Nine columns: Issuer Ticker, Name, Sector, Asset Class, Market Value,
  Weight (%), Notional Value, Nominal, Market Currency.
- The recorded ten-column variant inserts Type immediately after Name.

The reader checks the exact fund name, ISIN, benchmark, income policy, base
currency and share-class currency. The two recorded base-currency labels are
Base Currency and Fund Base Currency. Each configured fund selects its exact
label; both labels together, missing fields or duplicate fields are rejected.
The independent Number of Holdings must equal the number of raw source
Equity rows, with the same date as the Holdings table.

Market Value is explicitly denominated in USD for all enabled contracts.
Market Currency is a separate source attribute; it is not used to convert that
already denominated value a second time. Notional Value and Nominal are
validated numbers but never substituted for market value or weight. The
supported Money Market classification remains non-stock.

The normalized table retains the established financial constraints: valid
calendar date, no future date, at least ten lines, published weight sum in
98–102%, per-row value/weight consistency and the 0.1% bound on negative
relative to positive market value. Workbook validation adds the independent
whole-fund value check below. Calendar, row-count, negative-value and
weight tolerances are not loosened for availability.

### Whole-fund value and rounded weights

Every enabled workbook must contain one exact **Net Assets of Fund** row in
Key Facts, with precisely its value and as-of date. Its currency must match
the configured fund base currency; its date must match Holdings and Number
of Holdings. The value must be finite and strictly positive. Missing,
duplicate, conflicting-case, wrong-currency or wrong-date fields are rejected.
Net Assets of a share class, NAV per share and an inferred sum of positions
are never substituted for this field.

This is a separate published field within the same issuer workbook, not an
independent external valuation. Its evidence is bound again to the approved
fund, ISIN, currency and date when passed to the shared financial validator.
The signed sum of all market values must agree with it within **0.1%**:

`abs(sum(signed market values) - Net Assets of Fund) / Net Assets of Fund <= 0.001`.

The positive, negative and signed totals, the relative deviation and each
expected row weight must all remain finite. Finite individual cells cannot
bypass the checks by overflowing their aggregate. The existing limit on
negative market value is checked separately and remains unchanged.

For this validated workbook evidence only, a row's expected published weight
is `(row market value / Net Assets of Fund) * 100`. The same row tolerance is
retained: the greater of **0.05 percentage points** and **0.5% of the absolute
expected weight**. Ordinary CSV inputs without this evidence continue to use
their established signed-value and published-weight formula. A malformed or
absent workbook value never falls back to that CSV formula.

| Fund | Published Net Assets of Fund (USD) | Signed holdings value (USD) | Relative difference |
| --- | ---: | ---: | ---: |
| CSPX | 149,255,977,893 | 149,327,210,638.43 | 0.047725% |
| IWDA | 140,261,068,410 | 140,377,505,590.93 | 0.083015% |
| ACWI | 35,164,215,564 | 35,160,331,322.39 | 0.011046% |
| EIMI | 41,423,915,081 | 41,440,771,119.13 | 0.040692% |
| WSML | 8,738,289,563 | 8,739,074,164.77 | 0.008979% |
| India | 5,782,568,534 | 5,782,685,167.54 | 0.002017% |
| CNDX | 30,063,585,323 | 30,067,271,267.68 | 0.012260% |

The [earlier replay](https://github.com/Jasmetk0/FinanceOS/actions/runs/48863818516/job/150261603532)
showed why the additional evidence is needed. In EIMI, summing many rounded
small weights gives 98.35%. Scaling every expected row by that rounded sum
incorrectly rejected TSM's published 12.84% against 12.627071%. Using the
independently stated whole-fund assets gives 12.844138%, consistent with the
published row under the same tolerance. Samsung and SK Hynix also pass the
same check. All 2,814 raw Equity rows still agree with the declared count.

Returned coverage remains `min(100, sum(published weights))`; positive market
values determine the relative position weights within that coverage. Thus
the stronger validation does not fill EIMI's 1.65% or ACWI's 0.15% uncovered
portion. A regression uses 10 positions worth USD 865.30 and 300 worth
USD 4.49, with fund assets USD 10,000 and correctly rounded published weights
8.65% and 0.04%. Their published sum is 98.5%. The old CSV-only formula rejects
the large rows, while the workbook formula validates them and still produces
98.5% coverage: USD 9,850 mapped and USD 150 unallocated. Artificially scaling
all row weights down instead of rounding them is rejected.

### Type is additional evidence

When the source actually contains Type, it is preserved in the normalized CSV.
A stock classification requires Asset Class=Equity and explicit Type=EQUITY;
TRS, CFD, unknown or empty supplied Type remain other. The original format
without Type retains its established Asset Class policy. A missing Type column
is never fabricated with empty or inferred EQUITY values.

Type alone does not prove physical ownership. The unresolved fund-level CFD
disclosures in IUS3 and INRG remain blocking even though their individual rows
say EQUITY. The retained ten-column bodies contain EQUITY, CASH, FUND, FX and
FUTURE labels; they do not contain explicit TRS/CFD labels. Synthetic tests of
the actual producer separately prove correct treatment of those labels, and
do not pretend that such rows were observed in today's retained files.

All nonempty normalized CSV header names must be unique. A duplicate Type or
Market Value cannot silently select the first of two conflicting columns.

### Identity without guessing

Underlying ISIN, SEDOL, exchange and issuer location are absent and remain
unknown. No old CSV metadata, trading venue, currency or company name is used
to infer them.

Every duplicated Equity ticker, and every literal "-" Equity ticker, receives
a separate identifier containing its original ticker and worksheet row:
TICKER@WORKBOOK#ROWn. All original symbols are reserved before assigning any
identifier. A collision uses WORKBOOK-1, WORKBOOK-2 and so on. Generated
symbols are also reserved. Identical ticker, name and currency are still
separate source lines; no row silently replaces or aggregates another.

The number refers to the original worksheet row, including zero-value lines
before it. It identifies a row of that snapshot and does not claim stable
security identity across dates. The engine already scopes ID-less stocks to
their fund, preventing false merges with another fund or a directly held
share. Unambiguous source tickers and all source names/sectors remain available.
The retained-body replay checks that every positive source row is returned
exactly once.

## Bounded XML and transport

The reader validates the entire document and closing root. Limits are
8 MiB decoded input, 16 sheets, 40,000 rows, 250,000 cells, 32 columns and
16,384 characters per cell. Unknown elements/attributes, namespace rebinding,
DTD/external entities, formulas, external links, duplicate sheets, conflicting
cell indices and nested cell markup fail closed.

The retained CSPX file has four literal ampersands in exact marketing String
cells equal to its configured fund or benchmark name. Only those exact text
values in Fund Header, Growth of Hypothetical 10,000 or Key Facts are accepted.
The exception does not apply to Number/DateTime cells, holdings names,
attributes or arbitrary text. Correctly escaped source names are decoded
without entity resolution, file access or network access.

A redirect, partial response, malformed successful CSV or an unauthorized fund
does not permit another endpoint. Each allowed request uses a timeout, manual
redirect handling, omitted credentials and the actual decoded-stream 8 MiB
bound. A workbook must be HTTP 200 at its exact approved URL with the recorded
application/vnd.ms-excel media type.

## Provenance, cache and regression evidence

Successful responses and cache hits retain the actual workbook URL. The
diagnostic POST and global live canary accept only the exact primary or
explicit per-fund alternatives and report the real source. The diagnostic CLI
also reports the actual successful URL. A workbook is never presented as CSV.

Diagnostic reads bypass the production cache. Production refreshes preserve
monotonic as-of protection; failed or older downloads do not replace or renew
the previous snapshot. Source text preserves the recognized iShares holdings
prefix and explicitly discloses the workbook's missing identity/location
fields and the meaning of ambiguous row identifiers.

Tests exercise both headers, exact identities, published shortfall, unchanged
financial bounds, malformed dates/rows/counts, duplicate headers and cell
indices, unsafe XML, transport boundaries, cache provenance/isolation,
per-fund allowlisting and actual POST/global-CLI consumers. Whole-fund value
tests cover exact field selection, missing/duplicate fields, mismatched
dates/currencies, zero/negative/non-finite assets, aggregate disagreement,
overflow and the realistic 310-row rounding example. A signed-value fixture
would fail if the validator incorrectly summed only positive positions. Identity
tests include identical names/currencies with different values, a later real ticker
colliding with a generated identifier, zero-valued preceding rows, a second
fund and a directly held similar ticker. The synthetic explicit derivative
tests preserve value in other/unallocated exposure.

The standalone diagnostic workflow and its retained-body reader are isolated
development evidence and are not application release files.
