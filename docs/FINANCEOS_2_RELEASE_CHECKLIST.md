# FinanceOS 2.0 — candidate release checklist

## Current implementation candidate — PR #327

[PR #327](https://github.com/Jasmetk0/FinanceOS/pull/327) contains the current
2026-12-11 audit and follow-up repairs. Its description records the exact current
head, base, tested merge, completed workflow links and measured limits. The
[audit report](FINANCEOS_2_AUDIT_20261211.md) distinguishes complete automated
source inventory from targeted manual review.

Use that current revision evidence for code review. The earlier #115/#165/#168
records below are historical evidence and do not approve a later candidate.
A [complete installed desktop rehearsal](FINANCEOS_DESKTOP_LIFECYCLE_20261211.md)
passed on a disposable hosted Windows machine for the pinned `e3e54a4c` to `944a9640`
upgrade, including real npm/build/server, backup and isolated recovery. The user's
own Windows installation, broker reconciliation and private-backup acceptance
items remain open until their actual outcomes are recorded. Passing automated
checks alone does not complete those items.

Current PR #327 requires all eight applicable workflows at the same head/base:
Windows CI, complete source audit, dependency audit, production comparison,
retirement risk comparison, Trading 212 cash regression, annual report export and
existing AI boundary regression. The generic production fixture is now schema 10
(`generic-brokerage-v2`); its measurements cannot be compared directly with older
schema-9 timings. Separate diagnostic failures are explained in the linked reports.

The public iShares workbook contracts and their remaining limitations are recorded
in [the workbook report](XRAY_ISHARES_OFFICIAL_WORKBOOK.md). Seven individually
verified alternatives use the same-date whole-fund assets as an additional
financial cross-check. The original per-row tolerance, negative-exposure bound
and conservative coverage remain. IUS3, SEMI and INRG are not approved workbook
alternatives. A current public canary and private broker reconciliation are
different evidence; the PR description records the source-pinned public result.

## Historical release-gate records

Historical scope: integration PR #115, branch `integration/financeos-2-20261130`,
target `buuk`. This is a release gate, not a release announcement. Do not merge
solely because an earlier revision passed.

## 1. Pin and verify the candidate

- Record the PR head SHA, target/base SHA and the checked-out merge revision when GitHub tests a synthetic merge commit. Match each run to the same candidate and base; do not combine successes from different heads. If either revision changes, re-evaluate the evidence.
- Require completed successful Windows CI (lint, regression tests, production build, Stable and isolated Preview smoke, both PowerShell runtimes), production A/B benchmark and retirement risk benchmark. Missing, cancelled or skipped checks are not success.
- Inspect actual production comparison and fixture evidence: benchmark success is not a universal latency improvement; compare matching workloads, disclose changed AI privacy scope, incomplete memory samples, and investigate material regressions.
- Review remaining warnings and unresolved failures; archive the run links and the relevant benchmark reports before artifact expiry. No real financial records in CI artifacts.

## 2. Recovery and migration

- Verified same-version application recovery using synthetic Preview data, including complete financial row comparison; it is not a proven cross-version downgrade.
- On a separate Windows checkout, install new desktop shortcuts, launch, stop, update and relaunch with a disposable profile/fixture. Do not test an unreviewed migration on the real profile. The standard desktop launcher requires the Stable default data location; use a disposable Windows user or disposable VM for the actual installer/updater exercise.
- Preserve a private offline copy of the complete original data directory, including SQLite sidecars and original master key files. Stop all writers first. DPAPI keys require the original Windows user context. Confirm adequate free disk space.
- Review the checkpoint manifest and inspect/rehearse the standalone SQLite file. Do not overwrite a live database or assume an older build can read a newer schema. No automatic downgrade exists.

## 3. Product and privacy review

- Review roadmap coverage, UI and navigation; check Czech labels, accessibility, narrow/mobile layouts, privacy mode and local preferences.
- Confirm AI export opt-ins default off, account alias consistency and no automatic AI transfer. The export is not anonymous; provider details and free text remain sensitive. The experimental Ollama adapter must default off; synthetic probes and financial-data access require separate configuration, financial-data access requires exact current scoped evidence and a single-use explicit approval, and Preview must reject financial model access. Inspect the configured local service and disable its cloud features; loopback alone does not establish offline behavior. Verify real inference on synthetic data before considering actual financial data; do not enable the real-data feature automatically.
- Review financial correctness against synthetic/import fixtures, provider completeness warnings, tax evidence limitations and simulation assumptions. No invented broker-history coverage or guaranteed tax/investment outcomes.
- Confirm Stable does not accept the generated demo backup, Preview cannot use live provider setup/sync, and isolated recovery does not alter the original profile. Preview is not a network sandbox.

## 4. Release decision

- Record exact candidate/base SHAs, links to all three successful runs, benchmark findings, remaining known limitations, manual Windows rehearsal outcome and reviewer approval.
- Keep PR #115 Draft while any mandatory evidence is missing. No automatic merge, tag, installer distribution or user-profile migration.
- Only publish release notes and perform the merge after explicit approval and final revision recheck.

## Last fully verified reference (not current candidate approval)

V54 `323bc70e4c847f27b76b4f02fe7cf7e79b5a05c8`: [Windows CI](https://github.com/Jasmetk0/FinanceOS/actions/runs/46690582443), [production benchmark](https://github.com/Jasmetk0/FinanceOS/actions/runs/46690582454), [retirement risk benchmark](https://github.com/Jasmetk0/FinanceOS/actions/runs/46690582504) all succeeded. Later changes require their own evidence. Real Windows installation and cross-version rollback are not established by these checks.

Production benchmark report schema v9 records actual AI category/source row counts and the identifier alias policy, alongside existing transaction and journal scope. Interpret AI export latency and response-size changes in light of privacy scope differences even when the API schema name is unchanged. Earlier v8 reports remain historical evidence, not v9-equivalent evidence.

## Revision evidence artifacts

Each of the three workflows now emits a `revision-evidence.json` artifact and job summary before testing. The script compares the actual checkout with `GITHUB_SHA`; for pull-request events, it verifies the two raw merge parents against the event base and head. Production A/B baseline must match the event base; the retirement benchmark retains its separate fixed historical baseline. The artifacts identify test inputs, not successful outcomes: check each run's conclusion and compare the recorded head/base/tested revision across all three runs. No financial or credential data are included. V58 `d6615562c14a7436e40d1b9aa4763d767ab82734` ([CI](https://github.com/Jasmetk0/FinanceOS/actions/runs/46692552318), [production](https://github.com/Jasmetk0/FinanceOS/actions/runs/46692552373), [risk](https://github.com/Jasmetk0/FinanceOS/actions/runs/46692552841)) and V59 `c3dc515c44110758831a8631485ef4dd72ebda81` ([CI](https://github.com/Jasmetk0/FinanceOS/actions/runs/46693008523), [production](https://github.com/Jasmetk0/FinanceOS/actions/runs/46693008526), [risk](https://github.com/Jasmetk0/FinanceOS/actions/runs/46693008655)) passed all three workflows before introduction of these artifacts; current candidate requires fresh evidence.

Automated Windows shortcut creation/reinstallation is now covered by the shared installer writer and real COM `.lnk` inspection under both PowerShell runtimes. This is only the shortcut portion of the manual Windows rehearsal; launching the installed shortcut, updater network behavior, migration and the complete lifecycle still require evidence.

V65 `091d51fae36b00502cd8f6e09d7770889003352b` passed [Windows CI](https://github.com/Jasmetk0/FinanceOS/actions/runs/46696233285), [production benchmark](https://github.com/Jasmetk0/FinanceOS/actions/runs/46696233296) and [risk benchmark](https://github.com/Jasmetk0/FinanceOS/actions/runs/46696233330). The next revision extends the shortcut rehearsal to actual `.lnk` execution of inert fixtures, including updated Stop script execution. This does not yet test the real bootstrap fetching and launching the real updater, or migration of an existing profile.

The bootstrap-local rehearsal runs the actual installed desktop bootstrap against a disposable local bare Git origin with inert synthetic launcher scripts. It checks initial download, a second remote revision, and cached fallback when the origin becomes unavailable, with isolated LOCALAPPDATA and paths containing spaces. This checks loader behavior without using the real FinanceOS data directory, GitHub network or actual npm/build/server update. The new test still requires CI verification.

A separate public-only `node scripts/inspect-ishares-feeds.mjs` diagnostic is available to compare local iShares availability with hosted checks, without accessing the user's accounts or database. It shares the production strict parser. Live issuer coverage remains a release review item; successful synthetic tests do not establish live availability.

V73 Windows CI passed all 951 Node regression tests (0 failures), but failed during actual shortcut rehearsal cleanup because Windows still held the isolated launcher directory open. The test previously observed a marker without waiting for the launched process to exit. It now obtains the process handle from the actual `.lnk` launch, checks completion and exit status before inspecting the marker, and stops only the test-owned child if it times out. Cleanup uses bounded retries and still fails if the fixture cannot be removed. This is a test lifecycle correction, not a change to the production installer. Fresh Windows CI must confirm the fix; production and risk checks remain separate.

## V112 release review update

At reviewed head V111, latest fully verified reference was V110 `b5a25cbdcd0e0465fb6f8ef9594c5a609e382b23`: [CI](https://github.com/Jasmetk0/FinanceOS/actions/runs/46724942135), [production benchmark](https://github.com/Jasmetk0/FinanceOS/actions/runs/46724942066), [risk](https://github.com/Jasmetk0/FinanceOS/actions/runs/46724942068). V111 production still pending at review. The references are workflow conclusions, not a fresh inspection of all revision artifacts or proof of manual release gates. Outstanding: live iShares verification, actual broker evidence reconciliation, disposable Windows install/update/migration rehearsal, real local model synthetic inference and roadmap/visual review. See updated roadmap assessment. No release, merge, or real profile migration authorized.


## 2026-12-03 release review addendum — non-AI scope

Latest fully verified integration at review: #149 `28446ca9d8dceb5c4239d09aa438fdca1f436683`, base `8b6710bfef9e9ee2ef0236af46856dbd9bb6aca1`: [Windows](https://github.com/Jasmetk0/FinanceOS/actions/runs/47077229625), [production benchmark](https://github.com/Jasmetk0/FinanceOS/actions/runs/47077231528), [risk](https://github.com/Jasmetk0/FinanceOS/actions/runs/47077229584), [targeted annual/tax evidence](https://github.com/Jasmetk0/FinanceOS/actions/runs/47077229829), [source targeted verification](https://github.com/Jasmetk0/FinanceOS/actions/runs/47073929328). #150 annual cursor targeted run [47078338880](https://github.com/Jasmetk0/FinanceOS/actions/runs/47078338880) passed; #151 full integration at same head still in progress at review. Historical #115 references above are not current merge authorization. Verify exact candidate and actual production tree before merge.

Owner requested deferring additional AI development. Existing disabled-by-default AI safety gates remain; do not activate or extend the model for this non-AI release. Before Stable release: inspect private stopped-writer backup including original key context and exercise restore in isolation; perform real interactive Windows installation/update/launch acceptance; reconcile actual broker statements (especially complete Trading 212 cash history), document unresolved iShares availability and either repair or explicitly accept limited coverage; review planning/portfolio/tax assumptions, privacy and UI. These items remain open. No merge, tag or release authorization is implied by the implementation estimate.

## 2026-12-03 release evidence — #165 review snapshot

This supersedes earlier candidate-selection notes, not the underlying release gates. Production target `buuk` was verified at `8b6710bfef9e9ee2ef0236af46856dbd9bb6aca1`. No merge performed.

| Candidate | Exact head | Decision at review |
|---|---|---|
| [#159](https://github.com/Jasmetk0/FinanceOS/pull/159) | `d1c54f2d69479f286df344109ee9ff38e434741c` | Known green integrated fallback; eight successful workflow runs (including prior source cash coverage) |
| [#163](https://github.com/Jasmetk0/FinanceOS/pull/163) | `3731e731dcdd027365001b63a365b6e2ed84b9a6` | Adds verified all-date identity guards and private statement preparation; five of eight workflows passed at initial review |
| [#165](https://github.com/Jasmetk0/FinanceOS/pull/165) | `f2e93654a7a1ca4ca94efba9f88a7c222eae45b9` | Preferred integrated code candidate subject to fresh checks; includes exact green #162 income response files |
| [#164](https://github.com/Jasmetk0/FinanceOS/pull/164) | `ddf18f2b5b073eaf12988f9f77bee625519310d8` | Separate completed diagnostic; not required for code merge |

### Preferred candidate CI snapshot

These are observed workflow conclusions for #165, not an assertion that all nine passed or that all revision artifacts have been inspected. Re-read conclusions and match actual event base, head and tested merge revision before approval.

| Workflow | Run | Observed |
|---|---|---|
| Windows CI | [47159731018](https://github.com/Jasmetk0/FinanceOS/actions/runs/47159731018) | in progress |
| Production benchmark | [47159731072](https://github.com/Jasmetk0/FinanceOS/actions/runs/47159731072) | in progress |
| Retirement risk | [47159731137](https://github.com/Jasmetk0/FinanceOS/actions/runs/47159731137) | success |
| Annual report | [47159731153](https://github.com/Jasmetk0/FinanceOS/actions/runs/47159731153) | in progress |
| Trading 212 cash | [47159731519](https://github.com/Jasmetk0/FinanceOS/actions/runs/47159731519) | in progress |
| Checkpoint integrity | [47159731017](https://github.com/Jasmetk0/FinanceOS/actions/runs/47159731017) | success |
| Dependency gate | [47159731348](https://github.com/Jasmetk0/FinanceOS/actions/runs/47159731348) | success |
| Private statement preparation | [47159731214](https://github.com/Jasmetk0/FinanceOS/actions/runs/47159731214) | success |
| Income response integrity | [47159731458](https://github.com/Jasmetk0/FinanceOS/actions/runs/47159731458) | in progress |

Source #162 [47157170609](https://github.com/Jasmetk0/FinanceOS/actions/runs/47157170609) passed unit tests, lint, build and the production browser rejection/retry check. Do not separately merge #159/#160/#161/#162/#163 if #165 is approved as the single integrated change. Recheck ancestry and source parity if revisions change.

### Performance decision

[Isolated diagnostic 47159410871](https://github.com/Jasmetk0/FinanceOS/actions/runs/47159410871) measured #163 plus diagnostic files, not #165. Baseline is the production SHA above; actual tested merge revision `4b3f4ca3fb32729fec54ea6cca216b14936b04b2`. For 2k/50k transactions respectively, first-page medians 171.32→147.42 ms (−14.0%) and 465.43→369.66 ms (−20.6%); warm medians 27.41→25.26 ms (−7.8%) and 35.96→33.46 ms (−7.0%). Warm median CLI-process RSS increased 5.1% and 3.3%. Three independent first-page samples per variant/profile, five warm reads per process, one 2056.50 ms baseline large outlier. All observed candidate first-page samples faster than all corresponding baseline samples, not statistical proof. Earlier shared-process regression was not reproduced in this different workload; the original mixed workload results remain valid in their scope. No universal speed/RAM claim, no causal attribution or speculative index migration. Read actual #165 production report before merge decision.

### Private owner acceptance — not yet performed

Keep this evidence local; never paste real account amounts, hashes of private database files, paths, credentials, raw statements, or backup content into public PRs or Actions.

- [ ] Stop all writers. Preserve the full original profile (SQLite and sidecars, configuration and original key context) in a private offline backup; confirm free space. Do not move DPAPI keys to an unrelated Windows user.
- [ ] Select an original standalone FinanceOS pre-upgrade checkpoint. In the reviewed code checkout with Node 24, run `node scripts/inspect-checkpoint.mjs "<checkpoint-file>"`. Check integrity, foreign keys, standalone status and manifest locally. Do not treat a successful SQLite check as a successful application restore.
- [ ] Run `node scripts/recovery-rehearsal.mjs "<checkpoint-file>"` against the original checkpoint in the recovery/pre-upgrade-* directory. Verify the resulting separate copy; the script does not restore an app or copy keys. Rehearse application recovery separately on disposable data, never overwrite the live profile.
- [ ] Run `node scripts/inspect-trading212-statement.mjs "<checkpoint-file>"` and independently compare native-currency movements with broker statements as described in [private reconciliation](FINANCEOS_TRADING212_PRIVATE_RECONCILIATION.md). Optional normalized CSV comparison is aggregate-only. Exit 0 means report generated, not reconciliation passed. Review individual missing/duplicate rows, unassigned dates, nonexternal scope and historical coverage.
- [ ] In a disposable Windows user/VM, verify desktop install, shortcut launch, stop, update and relaunch with disposable data; test isolated Preview separately. Do not aim the standard Stable updater at an unmerged candidate or the real user profile.
- [ ] Review actual Czech UI/navigation, financial values and unknown/missing evidence, DCA, retirement goals, price history and privacy masking. Keep all existing AI transfer gates disabled; additional AI development is deferred.
- [ ] Run the existing public-only issuer diagnostic `node scripts/inspect-ishares-feeds.mjs` locally. Review source coverage and either fix or explicitly accept the unresolved iShares limitation; synthetic test success alone is not live coverage.
- [ ] Review exact source/target revisions, all checks and private acceptance outcomes. Obtain explicit owner approval for merge separately from Stable release and real-profile migration. Publish only non-sensitive pass/fail/blocked summaries.

No checkbox above was completed merely by preparing this document. No release or merge authorization.

## Subsequent verification — #165 and #168

#165 exact head `f2e93654a7a1ca4ca94efba9f88a7c222eae45b9` is now green on all nine workflow runs listed above (12 jobs). Windows CI: 1170/1170 tests, zero failures. Production, Windows, dependency and income logs identify the tested merge `7a15bdfc3b4adf5c7d00faa0692895208d8e5392` into the pinned buuk base. Other job conclusions checked; not all revision artifacts individually re-read. Candidate dependency gate passed, npm ci zero registry findings (baseline 11). No guarantee of absence of security flaws.

Production A/B run 47159731072: matching displayed XIRR and shared reconstruction evidence; 50k warm median dashboard -6.7%, history -19.8%, transactions -5.0%, investments -1.8%, performance +0.7%, account detail +5.9%. Small transactions +38.2% (13.7→18.9 ms); large first investments +33.9% in shared process; large lifetime RSS peak +10.1%. Mixed workload and isolated #164 results must remain distinct.

#168 exact head `6fffa682f13cca079a0da1f8e76eb19ea4ada3e1` passed [47163003161](https://github.com/Jasmetk0/FinanceOS/actions/runs/47163003161), six tests, all eight complete A/B objects identical. SQL/JS median unfiltered 2k 1.073→0.933 ms (−13.1%), 50k 24.524→20.929 ms (−14.7%); page 2 −12.4%/−14.5%, filtered −0.3%/−0.5%, literal search +6.0%/−2.1%. No HTTP/browser speed claim. Integrate exact #168 with this documentation delta only; fresh full CI on the resulting candidate required. #167 remains separate while its browser verification is pending. #165 remains known green fallback. No manual acceptance gate has been completed by this review.
