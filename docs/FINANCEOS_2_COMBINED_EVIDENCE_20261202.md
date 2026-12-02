# FinanceOS 2.0 — combined candidate evidence, 2026-12-02

Verification-only record, not release approval. Source PRs #126–#131 remain separate drafts above V121 (#115). The pinned source revisions are recorded in [the manifest](financeos-2-integration-rehearsal-pins.json). No actual PR has been merged. Do not merge this diagnostic PR instead of its source PRs.

## Verified historical runs

| Check | Run | Observed outcome |
|---|---|---|
| Combined regression | [46852306780](https://github.com/Jasmetk0/FinanceOS/actions/runs/46852306780) | Windows 1105/1105, Linux 1104 pass / 1 skip / 0 fail; lint, build, Preview recovery and Linux production browser succeeded. Both PowerShell runtimes passed on Windows. |
| Stable rejection of Preview demo | [46853240139](https://github.com/Jasmetk0/FinanceOS/actions/runs/46853240139) | Windows job succeeded including new Stable smoke; Linux browser not yet confirmed at review. |
| Combined production A/B/C | [46852786744](https://github.com/Jasmetk0/FinanceOS/actions/runs/46852786744) | Success. Same runner, sequential original then V121 then candidate; two fixtures, seven repetitions. |
| Retirement risk | [46853240170](https://github.com/Jasmetk0/FinanceOS/actions/runs/46853240170) | Success, exact result digests for all 18 mode/profile combinations against both baselines. |
| Synthetic cross-version migration | [46854151614](https://github.com/Jasmetk0/FinanceOS/actions/runs/46854151614) | Windows success; five stages, exact selected financial projections in six tables, SQLite integrity and foreign keys, checkpoint unchanged, independent old-version recovery. |
| CPI | [46851883935](https://github.com/Jasmetk0/FinanceOS/actions/runs/46851883935) | Both standalone jobs passed, including Preview. |
| Trading 212 | [46852227446](https://github.com/Jasmetk0/FinanceOS/actions/runs/46852227446) | Both standalone jobs passed, synthetic only. |

These runs used different diagnostic revisions. The application/source pins were unchanged, but their full Git trees differ. The evidence-parity workflow reconstructs four historical full trees, requires exact historical tree identities, and compares SHA-256 fingerprints of every release tree entry except explicitly named diagnostic-only additions. [Evidence parity run 46855279574](https://github.com/Jasmetk0/FinanceOS/actions/runs/46855279574) succeeded: all four historical full trees reproduced exactly, with the same SHA-256 release fingerprint across 741 tracked release files: `c1284b7a24ddda54d99533beec9de33a4d2782fc20bccbee244e3c9360605ebd`. This allows comparison of those historical source-equivalent reports, but does not replace the required final actual PR head/base checks.

## Measured HTTP median latency, 50,000 transactions

Milliseconds, full response body, not browser rendering.

| Route | Original buuk | V121 | Combined | Delta vs original |
|---|---:|---:|---:|---:|
| Dashboard | 190.5 | 61.0 | 61.4 | -67.8% |
| Investments | 41.4 | 49.2 | 29.8 | -28.0% |
| Performance | 258.7 | 135.8 | 139.8 | -46.0% |
| History | 1128.6 | 93.0 | 96.7 | -91.4% |
| Transactions | 88.2 | 77.7 | 75.4 | -14.5% |
| Analyst | 1196.6 | 20.0 | 21.7 | -98.2% |
| AI export | 1198.4 | 115.3 | 115.5 | -90.4% |

AI export default scope changed (250 transaction rows to zero; export-local identifiers); not a pure algorithm speedup. Displayed rounded XIRR, rendered reconstruction paths/axes/coverage, keyboard and pointer tooltip checks matched both baselines. Investment HTTP response bytes +68.6% versus original, -4.1% versus V121; first visit +12.0% versus original. Analyst response bytes +11.6% versus V121, median latency +8.8% (large) / +10.4% (small). Small first visits transactions +24.6%, analyst +30.9% versus V121, absolute deltas 6.0 and 4.0 ms; investigate if repeated material impact, no claim of universal improvement. Lifetime Linux process RSS high-water after HTTP: large 498.3→479.2 MiB versus original, small 377.9→400.1 MiB. Seven of seven route RSS samples reported. Synthetic fixtures and sequential run order limit generalization.

## Migration scope

Original SHA 95e99bc753667b28da384b34707fb6b27a91b037. 2,000 synthetic transactions, 20 holdings, four synthetic investment accounts, 730 days. Baseline normal startup repairs completed before oracle capture. Exact selected financial columns, not all metadata, in accounts, assets, holdings, transactions, snapshots and asset_prices. Empty connections; no credentials tested. Five stages all matched. Old version launched only on a separate pre-upgrade checkpoint copy, never on a migrated database. No installed launcher/updater, actual profile, DPAPI, rollback-in-place or cross-version downgrade claim.

## Remaining release gates

- Actual integration and final head/base revision evidence on #115, only after explicit authorization. Diagnostic ephemeral merges are not production integration.
- iShares public CSV 10/10 HTTP 400; internal tests passed. No verified alternative live provider coverage. Decide whether to defer live X-Ray with explicit limitations.
- Private actual broker evidence reconciliation, especially Trading 212 historical deposits/withdrawals and ambiguity; never upload account records to CI.
- Disposable Windows user or VM actual installed shortcut launch, update and restart with a private offline backup including SQLite sidecars and original key files. Synthetic database rehearsal is not this gate.
- Real local model inference on synthetic data with offline behavior verified; do not enable financial-data opt-in automatically.
- Human visual/privacy review, release notes, final approval. No tag or installer distribution yet.

## Additional analyst privacy and layout review

A separate synthetic-only production browser review checks seven local endpoints, four hostile header cases each, invalid queries, private cache headers, aggregate identifier minimization, explicit on-demand analysis, absence of browser model/external requests, 390px viewport containment, visual mask and privacy curtain persistence. It captures synthetic desktop/mobile screenshots as review artifacts, not proof of aesthetic quality. Await its CI outcome and human visual review; neither visual mode is data redaction or authentication.
