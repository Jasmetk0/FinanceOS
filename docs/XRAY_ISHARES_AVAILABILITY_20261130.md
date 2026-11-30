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
