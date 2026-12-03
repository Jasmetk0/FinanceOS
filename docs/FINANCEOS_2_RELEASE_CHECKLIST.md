# FinanceOS 2.0 — candidate release checklist

Scope: integration PR #115, branch `integration/financeos-2-20261130`, target `buuk`. This is a release gate, not a release announcement. Do not merge solely because an earlier revision passed.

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
