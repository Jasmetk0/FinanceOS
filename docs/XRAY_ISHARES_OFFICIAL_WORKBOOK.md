# iShares official workbook contracts

## Scope and evidence

The alternative is enabled only for individually verified **CSPX IE00B5BMR087,
portfolio 253743** and **India IE00BZCQB185, portfolio 297617**.
Both are USD accumulating share classes. The other eight configured iShares
funds retain their CSV adapters while their observed workbook variants are
reviewed. A similar advertised URL alone is insufficient to enable a fund.

The [official product page](https://www.ishares.com/uk/individual/en/products/253743/ishares-core-sp-500-ucits-etf-usd-acc-fund)
advertises the following download:

https://www.blackrock.com/varnish-api/uk-retail01-product-data/product-data/api/v1/get-fund-document?appSubType=ISHARES&appType=PRODUCT_PAGE&component=fundDownloadV2&locale=en_GB&portfolioId=253743&targetSite=ishares-uk&userType=individual

The [retained public response](https://github.com/Jasmetk0/FinanceOS/actions/runs/48854641895)
returned HTTP 200, application/vnd.ms-excel, 2,147,721 bytes and SHA-256
742490234871f38bd5a4f0f9e6b014c32cdac5fa522768a5ff738ec1054d89e3.
Its strict generic XML inspection failed on an unescaped marketing ampersand.
The [bounded follow-up inspection of those exact retained bytes](https://github.com/Jasmetk0/FinanceOS/actions/runs/48856048849)
identified the cause and recorded all worksheet structures and financial totals.
This evidence is public issuer data, independent of any investment account.

The file is **SpreadsheetML ss:Workbook**, not a ZIP-based OOXML XLSX file.
It contains Fund Header, Key Facts, Portfolio Characteristics, Holdings and
five other worksheets. The holdings table identifies the full collection
with "All", has its own "as of" date and exactly these columns:

| Column | Meaning used by FinanceOS |
| --- | --- |
| Issuer Ticker | Source ticker; no inferred exchange or ISIN |
| Name | Source security name |
| Sector | Existing conservative issuer-sector normalization |
| Asset Class | Equity, Cash, Cash Collateral and Margins, FX, Futures |
| Market Value | Value explicitly denominated in the fund base currency |
| Weight (%) | Independent published coverage and value-scale check |
| Notional Value | Parsed as a valid number; not substituted for market value |
| Nominal | Parsed as a valid number; not substituted for weight |
| Market Currency | Source currency; never used to infer issuer location |

For the retained **10 December 2026** response, the Key Facts ISIN is
IE00B5BMR087, the base and share-class currency are USD, the benchmark is
S&P 500 Index and Use of Income is Accumulating. The fund name also matches.
Portfolio Characteristics declares 504 holdings with the same date.
The Holdings table contains 504 equity rows, four cash rows, one cash collateral
row, one FX row and one futures row. No equity ticker is duplicated.

The 511 rows report 100.06% total published weight. Their positive market value
is USD 149,327,210,694.78; negative FX value is USD 56.35. The future has zero
market value and USD 289,173,000 notional value. Zero and negative rows do not
become positive stock exposure. The existing model represents positive market
value and retains its existing limitation for small negative/derivative lines.
It does not claim delta-adjusted derivative look-through.

## Validation boundary

The reader is restricted to the observed SpreadsheetML grammar. It checks the
entire document, including the closing root, and bounds decoded input to 8 MiB,
16 sheets, 40,000 rows, 250,000 cells, 32 columns and 16,384 characters per cell.
Unknown elements/attributes, namespace rebinding, DTDs/entities, formulas,
external links, duplicate sheets, conflicting indices and nested cell markup
are rejected. XML character references are decoded without resolving entities
or performing network/file access.

The retained issuer document contains **four literal ampersands**, exclusively
in complete String cells equal to "iShares Core S&P 500 UCITS ETF" or
"S&P 500 Index". The reader accepts only these exact marketing strings in
Fund Header, Growth of Hypothetical 10,000 or Key Facts. It does not repair
arbitrary malformed XML, holdings names or attributes. Correctly escaped
security names remain correctly decoded.

Fund identity, full-table marker, exact headers, count/date agreement and unique
equity tickers are mandatory. Underlying ISIN, SEDOL, exchange and issuer
location are absent in this format and remain **unknown**. A duplicate ticker
without a distinguishing identifier is rejected rather than merged.

The normalized table passes the existing CSV financial validator unchanged:
valid calendar date, no future date, at least ten source lines, published
weights in 98–102%, per-row agreement between weights and base market value,
and the existing bound on negative exposure. A published shortfall below 100%
remains uncovered; normalization never manufactures full published coverage.
The independent Number of Holdings must equal the equity-row count, preventing
a truncated subset from claiming completeness.

## Transport, provenance and cache

The original CSV remains the first request. Only its HTTP 400 response may
trigger this one explicitly allowlisted alternative. A redirect, partial HTTP
response, malformed successful CSV, forbidden request or unknown fund does
not authorize a different endpoint. Each request uses a timeout, manual
redirect handling, omitted credentials and the actual decoded-stream 8 MiB
limit. The workbook response must be HTTP 200 with its exact approved URL and
application/vnd.ms-excel media type.

The successful response and cache retain the **actual workbook URL**. The
diagnostic POST accepts only the fund's explicit primary/alternative URLs and
reports the source that actually supplied the data. The CLI also reports that
source URL on success. A workbook is never presented as a CSV download.

Diagnostic reads still bypass the production cache entirely. Production
updates retain monotonic as-of protection; failed or older responses do not
replace or renew the last valid snapshot. Rows retain the recognized
"iShares official holdings (" prefix and explicitly identify the workbook and
its missing identity/location fields. They never inherit old CSV metadata.
The engine keeps ID-less equity identity within its fund, and existing identity
coverage diagnostics continue to show that limitation.

## Regression coverage

Synthetic tests cover exact fund identity, source allowlisting, calendar and
row-count mismatch, truncation, duplicate headers/tickers, value/weight
inconsistency, negative exposure, published shortfall, missing identifiers,
cash/futures classification, XML bounds/entities/indices, strict transport,
cache provenance, diagnostic isolation and rejected-response preservation.
The actual diagnostic route test exercises the explicit workbook alternative.

The retained official body and a separate live request are checked by an
isolated diagnostic workflow using the same production parser. The diagnostic
workflow is not part of the application release. A successful old response is
evidence of its recorded date and contract, not a guarantee of future issuer
availability.

## Individually verified India extension

The [bounded public batch](https://github.com/Jasmetk0/FinanceOS/actions/runs/48860273692)
read all nine other officially advertised downloads once. Only India passed
the same unmodified workbook and CSV financial parsers. Its identity is
IE00BZCQB185, iShares MSCI India UCITS ETF, benchmark MSCI India Index (Net),
base/share-class currency USD, income Accumulating. Its explicit approved URL
uses portfolioId=297617 with the same other parameters as the advertised CSPX
URL; the implementation stores the whole URL independently.

The 1,044,711-byte response has SHA-256
51ea38699eba07cea49dfef3c6fd1b0141888a13d0c97c3cf92b96b934116bb3.
Its 10 December 2026 table contains 173 source rows, including 168 equity rows,
with 100.03% published weight, USD 5,782,685,167.54 positive market value and
no negative value. The parser preserves 172 positive rows, of which four are
non-equity, and agrees with the separate Number of Holdings metadata.

The same run also passed all 58 initial targeted Node tests and both retained
and independent live CSPX parsing. Its typecheck found a TypeScript control-flow
narrowing issue in the rejecting helper; a subsequent declaration-only fix
preserves the runtime checks. Final validation must include that corrected
source and the separate India allowlist tests.

The eight other bodies were retained with their hashes for offline review.
Their observed column/classification/currency/identifier differences are not
permission to infer data or relax count, date, value or published-weight guards.
