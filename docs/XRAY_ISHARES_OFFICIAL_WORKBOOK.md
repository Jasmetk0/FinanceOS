# Verified iShares official workbook contracts

## Enabled sources and observed evidence

The alternative workbook download is enabled for these **six individually
verified funds**. Every row below refers to the exact retained public issuer
body dated **10 December 2026**, not to a private investment account.

| Fund | ISIN | Product | Source Equity rows | Positive rows returned | Published weight | Returned coverage |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| CSPX / SXR8 | IE00B5BMR087 | 253743 | 504 | 509 | 100.06% | 100.00% |
| IWDA / EUNL | IE00B4L5Y983 | 251882 | 1214 | 1230 | 100.18% | 100.00% |
| ACWI / IUSQ | IE00B6R52259 | 251850 | 1609 | 1648 | 99.85% | 99.85% |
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

The [complete retained-body replay](https://github.com/Jasmetk0/FinanceOS/actions/runs/48863818516)
passed 64 targeted Node regressions, Next type generation, TypeScript and
changed-file lint. It then applied the same workbook reader and unchanged CSV
financial validator to all ten exact public bodies. Six passed. The remaining
four are deliberately absent from the production alternative allowlist.

**ACWI retains 99.85% coverage and 0.15% uncovered.** Published weights are not
automatically normalized upward to 100%. The diagnostic health threshold is
98%, so a healthy source can still have a disclosed uncovered remainder.
Cash, funds and other non-stock positions remain separate from equity
look-through; total coverage is not the same as stock coverage.

## Sources retained but not activated

| Fund | Recorded limitation | Result |
| --- | --- | --- |
| EIMI / IE00BKM4GZ66 | The published sum is 98.35%, and all 2,814 Equity rows agree with the declared count. The unchanged row-weight check nevertheless rejects TSM: published 12.84%, expected 12.627071%, tolerance 0.063135%; Samsung and SK Hynix also exceed their tolerance. | No workbook alternative enabled; no relaxed tolerance or manufactured full coverage. |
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

The normalized table passes the existing CSV financial checks unchanged:
valid calendar date, no future date, at least ten lines, published weight sum
in 98–102%, per-row value/weight consistency and the 0.1% bound on negative
relative to positive market value. Calendar, row-count, negative-value and
weight tolerances are not loosened for availability.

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
financial guards, malformed dates/rows/counts, duplicate headers and cell
indices, unsafe XML, transport boundaries, cache provenance/isolation,
per-fund allowlisting and actual POST/global-CLI consumers. Identity tests
include identical names/currencies with different values, a later real ticker
colliding with a generated identifier, zero-valued preceding rows, a second
fund and a directly held similar ticker. The synthetic explicit derivative
tests preserve value in other/unallocated exposure.

The standalone diagnostic workflow and its retained-body reader are isolated
development evidence and are not application release files.
