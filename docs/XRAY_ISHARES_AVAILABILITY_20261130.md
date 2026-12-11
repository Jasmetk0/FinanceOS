# iShares availability and completeness audit

## Current 2026-12-11 follow-up

The previous CSV endpoint failure was reproduced from a hosted runner on the exact
`944a9640064e2cdcc3af79510f38a58b4d04411f` source:
[public canary 48851779943](https://github.com/Jasmetk0/FinanceOS/actions/runs/48851779943).
All ten iShares CSV endpoints returned HTTP 400. The independently reachable
official CSPX page still advertised its original CSV link; the bounded response
body was `Unknown site: uk`. This identifies the observed response, not a universal
outage or a proven root cause.

Each of the ten official product pages also advertises its own BlackRock fund
download. A bounded, credential-free batch retained all ten HTTP-200 SpreadsheetML
responses with content hashes:
[public evidence 48860273692](https://github.com/Jasmetk0/FinanceOS/actions/runs/48860273692).
The subsequent schema and Type inventories used those retained bytes with no new
issuer requests:
[structure/type inventory 48862011626](https://github.com/Jasmetk0/FinanceOS/actions/runs/48862011626).

The implemented workbook contract, independently checked fund identities, parser
constraints and per-fund results are in
[the official workbook report](XRAY_ISHARES_OFFICIAL_WORKBOOK.md).
The current PR description links its final source-pinned public canary. A successful
retained response establishes the recorded source and holdings date; current
availability and the user's local network are separate observations.

The CSV remains the primary source. Only its HTTP 400 may select that fund's
explicitly reviewed alternate URL. Unsupported responses, redirects, an invalid
successful CSV or an unexpected source do not authorize arbitrary fallback.
Both the actual workbook provenance and absent security identifiers remain visible.
No ISIN, SEDOL, exchange or issuer location is guessed from a ticker.

Published shortfalls remain uncovered, and the existing 0.1% negative-to-positive
market-value limit is unchanged. The retained SmallCap 600 and semiconductor files
exceed that limit (approximately 0.47564% and 0.91019% respectively). They are not
certified for the current positive-market-value model merely because HTTP succeeds.
The retained INRG and SmallCap 600 workbooks also explicitly disclose that some
positions are obtained through CFDs, while every reported Equity line still has
Type=EQUITY. The file does not distinguish those derivative lines. INRG is therefore
not enabled as an approved workbook even though its 0.09584% negative ratio alone
would pass. Type is additional source classification, not independent proof of
physical ownership. These are limitations of these specific workbook contracts.
A stale or rejected source cannot replace or renew a previously validated snapshot.

The observations below are the historical November/December investigation.
Statements that no alternative had yet been verified describe those earlier
revisions; they do not supersede the dated follow-up above.

## Historical investigation — 2026-11-30

## Observed
- GitHub Actions run 46279075995 on 2026-11-29: all ten iShares CSV downloads returned HTTP 400; four of the other five public sources were stale.
- On 2026-11-30 the official CSPX product page still advertised the exact existing CSV link; opening that public link from the web research environment also returned HTTP 400.
- Official product page: https://www.ishares.com/uk/individual/en/products/253743/ishares-core-sp-500-ucits-etf-usd-acc-fund
- This is not proof of an invalid URL or a universal outage. The local Windows instance has not been tested; network-specific restrictions are possible.

## Implemented safeguards
The network adapter now requires an independent published Weight (%) column, rejects totals outside 98–102%, cross-checks each weight against market value, rejects future dates, and preserves a reported shortfall rather than scaling a possibly incomplete basket to 100%. The existing market-value-only parser mode remains for synthetic fixtures; the live adapter always selects the strict mode. Small signed market values still follow the existing negative-exposure limit.

HTTP 400/403 are failures, not empty successful portfolios. Previously validated browser snapshots continue to be retained by the existing reconciliation mechanism when the upstream fetch fails. No change to source URL, issuer identity, or LYMS proxy classification.

## Follow-up before claiming restored live service
1. Open Portfolio X-Ray issuer diagnostics on the actual local FinanceOS machine and compare the results with the hosted canary.
2. If the official CSV also fails locally, verify an alternative official documented public export and its full schema and fund identity before adopting it. Do not treat top holdings, third-party proxy weights, or arbitrary alternate URLs as exact fund holdings.
3. Validate the strict coverage guard with a successful full live issuer file; thresholds are conservative engineering assumptions, not a guarantee of official NAV or complete identity metadata.

## Local read-only network diagnostic

Run `node scripts/inspect-ishares-feeds.mjs` from the repository with Node 24. It calls the same strict production parser for all ten public allowlisted funds sequentially, with forced fresh fetches. The JSON report includes only public ISIN/product ID, HTTP status, validation result, holdings date, age, parsed row count and total validated weight. It never opens the local database, uses broker credentials, or prints response bodies or arbitrary upstream errors. A seven-calendar-day threshold is a conservative diagnostic policy, not the issuer's publication SLA. Nonzero exit means at least one unavailable, rejected or stale source. No source URL changes were made: the official UK and Czech product pages continue to advertise holdings downloads, but a full alternative CSV was not successfully verified. Local diagnostics and a successful full live file are still required.

The production iShares HTTP reader now caps actual streamed response bytes at 8 MiB, even when Content-Length is missing or misleading. Oversized streams are cancelled before parsing; UTF-8 is decoded across chunk boundaries. Invalid responses and validated older dates cannot replace the last verified in-process snapshot. The existing browser retention remains separate; no claim of restored live availability is made. Synthetic tests cover stream cancellation, cache mutation isolation, Unicode decoding and older-date rejection.

Browser reconciliation additionally rejects incoming automatic fund snapshots with mixed provenance, mixed economic exposure basis, a mismatch between declared and actual row counts (when supplied), or a holdings date more than one UTC calendar day in the future (consistent with the existing issuer freshness policy). Validation precedes replacement; invalid batches leave the previous caller-owned snapshot unchanged. This does not independently establish issuer authenticity or completeness, and one invalid batch can defer updates to otherwise valid funds. Regression tests exercise the actual shared reconciliation function with synthetic rows.

V69 CI exposed an interaction between consecutive diagnostic probes and the newly protected server cache: an older but structurally valid response was incorrectly classified as a validation error. The diagnostic now explicitly uses a cache-independent transport/strict-parser path: no cache reads, writes or expiry renewal. The ordinary application still rejects rollback. A regression test seeds the production cache, probes both older and newer valid responses, and checks that the original cached rows and timestamp remain unchanged. V69 failed the stale-classification assertion; fresh CI is required to confirm the correction.

Browser refresh now isolates invalid fund snapshots when the envelope identifies each fund unambiguously. Valid funds advance independently; rejected funds retain compatible previous rows if available, are marked as errors, and are excluded from the displayed success count. Sold funds are removed. A duplicate status, unassigned row or corrupt previous cache still rejects the entire batch. The strict single-fund reconciliation remains the authority, and the UI stores effective (not falsely successful) statuses. New tests cover partial success, absent fallback and ambiguous envelopes. This does not resolve live iShares availability.

Stored automatic issuer snapshots now validate unique fund metadata, fund membership, coherent dates/provenance/economic basis, the identity-reference role and HTTPS source links before browser restoration. Last-attempt metadata can legitimately differ from retained rows after a failure or regression, so its counts and dates are not treated as the saved snapshot's identity. Invalid cache is ignored, not repaired or represented as a successful refresh. The existing 60-day shared cache expiry policy remains unchanged. Updated the older UI wiring regression assertion for the V72 independent reconciliation entry point. V71 Windows CI passed; V69/V70 had the same diagnostic cache-isolation failure, now corrected in V71.

Persisted v1 browser snapshots now optionally store a per-ISIN save clock. Retained funds keep their previous clock (legacy records inherit the original shared timestamp); a fresh accepted snapshot advances only its own clock, and a server-cache hit uses the reported download time. At restore and persistence, expired groups are pruned and marked unavailable independently of current groups. The 60-day window is a backup retention policy, not proof of fresh issuer holdings. Legacy records without per-fund clocks retain their original expiry. The open page may still hold its last validated in-memory rows until refresh/reload; no timer-based eviction is introduced. V72's only CI failure was an obsolete source wiring assertion, fixed in V73; latest changes require new verification.

Concurrent refresh requests in one X-Ray component now use a latest-request gate and abort superseded fetches. Late results cannot replace rows, status or loading state. Cache writes are serialized within that component, skipping superseded queued writes; failures do not poison later writes. Cached responses lacking a valid download timestamp no longer renew a fund's persistence clock. This is not a cross-tab locking protocol: separate tabs still have independent refresh gates and storage writes. Regression tests exercise request supersession, parent cancellation and ordered asynchronous writes. V71 passed all three workflows; current candidate remains Draft pending verification.

## Follow-up — 2026-12-01

Strict transport regression job 142987503870 passed in [run 46743710603](https://github.com/Jasmetk0/FinanceOS/actions/runs/46743710603). Public-source job 142987503528 returned HTTP 400 for every one of the ten exact allowlisted CSVs; no CSV passed to the parser. Independently, the official CSPX product page above was reachable through the research environment and still advertised the exact existing CSV link; clicking it returned HTTP 400 again. These observations distinguish a failed export from proof of a universal issuer outage, but do not establish the cause. No alternative official full export was verified.

The transport now refuses redirects before following any destination, accepts HTTP 200 only, omits credentials/referrer and cancels rejected bodies. It deliberately does not follow undocumented same-origin redirects either. A separate bounded product-page diagnostic (`node scripts/inspect-ishares-product-page.mjs`) checks one fixed CSPX page for the expected ISIN text and exact advertised CSV href. It never follows discovered links or uses page contents as holdings. Absence of literal evidence can also reflect client-side rendering. Hosted and local results may differ. The new combined diagnostic and regression results are pending. Still required: run the existing holdings diagnostic locally using Node 24, and verify a successful complete official file before claiming restored live availability.
