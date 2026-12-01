# iShares availability and completeness audit — 2026-11-30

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
