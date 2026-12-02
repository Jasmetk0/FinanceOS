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

A separate synthetic-only production browser review checks seven local endpoints, four hostile header cases each, invalid queries, private cache headers, aggregate identifier minimization, explicit on-demand analysis, absence of browser model/external requests, 390px viewport containment, visual mask and privacy curtain persistence. It captures synthetic desktop/mobile screenshots as review artifacts, not proof of aesthetic quality. [Analyst review 46856058492](https://github.com/Jasmetk0/FinanceOS/actions/runs/46856058492) succeeded on release fingerprint c1284b7a24ddda54d99533beec9de33a4d2782fc20bccbee244e3c9360605ebd: 7 endpoints, 28 rejected hostile requests, 7 invalid queries, private headers, explicit fetching, no browser model calls or external requests, zero page errors, 390px containment, mask and curtain reload. Human visual review of synthetic screenshots still pending; neither visual mode is data redaction or authentication.

## Integration handoff — explicit authorization required

Rechecked on 2026-12-02: all six source PR heads exactly match the manifest, all are drafts and individually mergeable against V121. PR #115 still has head `7c6f1b7a31da2376562236e674c9b202d9aa6835` and target base `95e99bc753667b28da384b34707fb6b27a91b037`. Individually mergeable does not mean conflict-free sequential integration.

**Decision now: eligible for an isolated actual integration candidate, not eligible for production release.** After explicit authorization to assemble an actual candidate:
1. Recheck all seven heads, target base, and the six source branch tips against the pinned manifest; stop on drift.
2. On a new private integration branch derived from V121, combine #126, #127, #128, #129, #130, #131 in that order. Resolve only the reviewed DCA Manager overlap as in the rehearsed script, preserve all three planning-browser hunks. Do not copy the diagnostic branch as the product or merge the original superseded PRs separately.
3. Require the exact 741-entry release fingerprint above using the same fixed exclusions (diagnostic-only files must not replace real product files). A mismatch is a new candidate and requires review and fresh tests. Preserve the source commit ancestry, no forced update.
4. Open or update the actual integration candidate for review against the pinned buuk base, keep it Draft, rerun the mandatory Windows CI, production benchmark and retirement benchmark on that exact head/base. Review revision evidence and reports, including absolute regressions. Do not mark the draft ready or publish until the remaining gates are resolved.
5. The diagnostic PR #132 is not a release merge target. Do not merge overlapping constituent PRs into buuk alongside #115 or its eventual consolidated successor. Close/supersede redundant PRs only after the actual source ancestry and result have been verified and the user approves that action.

## Manual verification runbook (private, no real data in CI)

### A. Actual Windows launcher lifecycle

Use a disposable Windows VM or separate disposable Windows user with no access to the actual FinanceOS profile, read-only broker keys, or the real Desktop shortcuts. The installed launcher always follows its configured repository's origin/buuk, so **do not use it to start an unmerged candidate from a real checkout**. Use a disposable local origin in the isolated VM/user, exposing a baseline buuk then the reviewed candidate as a fast-forward buuk update. Before install, record baseline/candidate SHA, Windows version, Node 24 version and clean checkout status. Use the actual `INSTALL_DESKTOP_LAUNCHER.cmd`, real FinanceOS shortcut and Stop shortcut; verify loopback health, absence of real connections, synthetic history and checkpoint manifest. Stop with the installed shortcut, confirm both owned server and sync worker stopped without affecting unrelated processes. Then update only the disposable origin and start via the installed shortcut; verify installed build revision, checkpoint previous/target revisions, synthetic row totals and restart. Preserve test logs locally. Fail on any ownership ambiguity, dirty worktree, missing checkpoint, failed build or changed unexplained financial values. Do not use a production account or create a live broker connection. This is separate from the already passed CI database migration.

### B. Provider reconciliation

Use a privately retained statement and the corresponding account/date scope. Compare counts, native currency amounts, and external deposits/withdrawals separately before CZK conversion; compare account identity, transaction IDs, timestamps, reversal signs, ambiguous matches and pending/unclassified rows. Distinguish Invest and card/Spending, exclude internal movements and duplicate enrichment. Compare both opening/closing balances and external net funding when the statement supports them; account value changes are not net contributions. A partial statement cannot prove full history. Do not force a missing match or edit the ledger to obtain equality. Reconcile one complete available period, then earliest and latest history boundaries. Share only redacted pass/fail and aggregate discrepancy counts if desired, never API keys, raw statements, IDs, financial rows or master-key files in GitHub/CI.

### C. iShares public-only test

In a separate checkout containing the pinned #128 changes, use Node 24 and run `node scripts/inspect-ishares-feeds.mjs`. This contacts only the fixed public URLs and reads no account database. Record HTTP status, data date, row count and weight total from the sanitized report; distinguish validation failures from transport and stale data. If unavailable, keep missing coverage explicit; do not substitute inferred holdings or reuse stale weights as current. A product decision is required to defer the feature with clearly documented limitations if no verified live source becomes available.

### D. Actual local model smoke

Use a separate synthetic-only profile, no account connections and an independently trusted local Ollama installation/model. Obtain the model before isolating network egress; disable any cloud/model-provider features and verify the service binds to loopback. Keep `FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA=0`, set `FINANCEOS_LOCAL_MODEL_ENABLED=1` and `FINANCEOS_LOCAL_MODEL` to the exact installed local model tag only for the test process. Run only the two fixed synthetic probe scenarios from the Analyst UI with external price fetch off. Verify a meaningful response to the arithmetic question (60 CZK), valid structured evidence IDs for the fictional portfolio, no non-loopback egress and no model access after disabling the flag. A loopback URL and a mocked server test do not independently establish offline real inference. Do not enable approved financial-data transmission during the test.

### E. Human visual and accessibility review

Download the synthetic screenshots from the successful analyst review artifact before expiry. Inspect desktop and 390px layouts for clipped text, hierarchy, table scrolling, keyboard focus, readable contrast and correct Czech labels. Repeat representative Dashboard, Investments, History, Analyst and Plan interactions on the isolated candidate. Distinguish visual privacy curtain from security/redaction. Record screenshot review and issues; CI geometry success alone is not visual approval.

### Evidence to return (no private details)

| Gate | Result | Safe evidence |
|---|---|---|
| Installed Windows update | Not run | Candidate SHA, pass/fail, checkpoint revision match, restart status |
| Broker reconciliation | Not run | Date scope if comfortable, discrepancy counts, unknown coverage |
| iShares | Hosted 10/10 HTTP 400 | Public sanitized diagnostic status/date/count |
| Actual local model | Not run | Model tag if desired, synthetic tests pass/fail, verified no non-loopback egress |
| Human visual review | Not run | Synthetic screenshot findings |
| Final actual candidate CI | Not run | Exact head/base and three run links |

Do not include database paths containing personal names, credentials, financial amounts, raw records, or complete private logs. No production merge, release tag, installer distribution, real profile migration or automatic downgrade is authorized by this handoff.
