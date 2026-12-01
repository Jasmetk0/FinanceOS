# FinanceOS 2.0 integration candidate — 2026-11-30

Base: `95e99bc753667b28da384b34707fb6b27a91b037`. Main branch is untouched.

Includes exact heads of the following work packages:
- #100 `767022a8beb7a8396c06b612dd6736d25443d0ea`
- #106 `e7115a37843d965378bc8de9a0c39acf6dfd604b`
- #107 `e7d3014e052e373076eee6c369c087a490889b08`
- #108 `bdac4c3a978f68cec4ad41f9869022b5a9c38a6e`
- #109 `030cf869208f23c778c32878b0e886e3fdf589c4`
- #110 `b0dfc099181d6c2e9006a84a7d063450b6fb6157`
- #111 `0bdc76c85ddae9bfde49a33dce34892f84859daa`
- #112 `94598468c7d809fb65bd9939a5ba303fea031f41`
- #113 `1a41340ae0e4d64f4c16137faa51987cdf68b067`
- #114 `f7c6fa4dfb2322994a0c4d06494980fcb806dec5`

Only two file paths overlap: analytics.ts (#108/#111/#112) and accounts/[id]/page.tsx (#110/#111). Their patches were checked against the exact base and reconstructed separately to match each source branch, then combined with non-overlapping edits; the three imports are retained. All other paths reuse exact source blobs.

The benchmark workflow is intentionally changed to build the actual base and this candidate on one Ubuntu runner, with the same synthetic fixtures and sample count. Baseline is run first, so execution-order bias and hosted machine variance remain possible. Report includes raw samples and decoded HTTP response sizes; this is not browser paint, peak RAM, accounting reconciliation or live brokerage verification.

Review and production CI must pass before any main-branch merge. Individual PRs remain open. No real account data or credentials are required.

## Revision 2

Adds #116 (c0abb6c486828ef4f8c7688bf7895117168b1406) and #117 (d9f96d82720909481df14b30912a955200f30227). The exact original XIRR block was verified unchanged before replacing it with the module import; chart files are reused verbatim. Both individual CI runs succeeded. Prior A/B run 46447095533 applies to revision 1 only.

## Revision 3: workspace personalization

Integrates #118 (67f0707e52b829cd109fd530605b7b38904e3399) and #119 (b5a19d804d1821520518966e1e911bdbca5ed08c). Home retains the chart-only analytics from #112. A single keyed grid preserves interactive chart state during reordering and column changes. Hidden panels unmount, but critical metrics and warning banners remain outside the customizable grid. Local preference writes that fail while reads still succeed now use an explicit session-only fallback. Default panel split is approximately 2:1 on the first row and equal on the second. New combined verification required.

## Revision 4: investment workspace

Includes #120 (9af897b9451288106ca1f1371ae1c7f5cede7425) and stacked #121 (a15e4d4a3a52127c32797137a8d68fdae5919a2b). Exact asset-id links from #111 retained. Grouped positions retain their underlying identities. #120 CI passed; #121 targets the #120 branch, which is not covered by the buuk-only CI trigger, so combined CI is required.

## Revision 5: direct position risk and recorded purchase budgets

Adds #122 (ce45e11d61b76ae22293bbb17a987c6e784e68e8) and stacked #123 (608d9ac8292040d731a10a29d2b7ecaf181224f7); preserves #112 dashboard query options. Revision 4 passed CI (46456866587) and browser A/B (46456866592). #122 passed its individual CI (46456759891); #123 requires combined CI because its parent branch is outside the buuk-only trigger. Purchase limits refer to recorded gross negative CZK buy amounts, not net invested capital or lot cost basis. Incomplete history and missing FX prevent a definitive available buying-capacity claim.

## Revision 6: calendar DCA planning

Integrates #124 (c15403fb344bf6b490ea542d800111bad2d899c8) and #125 (babd159ba465cb4a5a292b0285d6ed24348db3cd); the explicit DcaPhase type correction is included in both branches. DCA calendar, summary and user-entered inflation preview are local preferences, not orders or guaranteed broker-history reconciliation. Revision 5 passed CI 46458871100 and Chromium A/B 46458871106. Combined CI required.

## Revision 7: planning durability and X-Ray limits

The prior integration head 279b53d61e2f866493430acc97a4ce4e8b95b925 passed CI 46469440600 and the browser benchmark 46469440004 (including the original three-group planning backup/export/restore). The new sector rules use the existing classified/unclassified X-Ray NAV, count proxy uncertainty only once, and do not claim live risk or infer unknown sectors. Optional lookthrough and sectors arrays extend the existing version-1 plan snapshot; absent/empty optional arrays normalize to the old canonical form. Restoring an older snapshot explicitly clears these rules after confirmation. The browser backup test now checks all five groups. New CI and browser results required. No geography inference or automatic trades.


## AI context privacy and lightweight analyst preview (2026-12-01)

The integration head `48ce9ef805f301285ecd88f3a2419da04421e0d3` passed CI (46679330407), production benchmark (46679330359) and retirement risk benchmark (46679330251). The AI Context v2 download defaults to portfolio analytics; transaction rows, investment journal and provider details are independent per-download opt-ins. Transaction projection omits notes, external IDs and source/account labels; financial data remain personal, not anonymous. No external AI request is sent. The populated Trading 212 fixture and browser download test verify the opt-ins. The analyst page now reads only inventory counts; the full analytics export is constructed only at the export endpoint. Raw account snapshot count is explicitly distinct from the combined history series length. New CI is required for the preview revision.

## AI cash-flow label minimization

The AI export now defaults to monthly cash-flow aggregates and totals only; the user-defined category and income-source breakdowns require independent `cashFlowLabels=1` consent. The latter span all recorded history, unlike the bounded monthly series. The underlying cash-flow queries skip both label breakdown queries for the default AI export; ordinary cash-flow pages retain their previous behavior. The v2 JSON shape is additive (new selectedSections flag; existing arrays remain arrays). Financial amounts, other portfolio labels and names remain personal and the export is not anonymous. Populated production fixtures check that user-defined labels are absent by default and present only when requested, without altering aggregates. New verification required.

The populated AI label privacy benchmark creates a dedicated zero-value synthetic manual account and income row rather than relying on an existing manual account. It checks the aggregate delta relative to the original fixture, then removes both synthetic records and requires the original cash-flow result to be unchanged. The earlier V55/V56 CI failure was due to duplicated PowerShell source, repaired in V57; no cash-flow privacy failure was shown by those CI logs. Full candidate benchmark verification remains required.

## AI export-local identifiers

The main portfolio analytics now use per-export account, holding and asset aliases rather than internal IDs. Account names are replaced by the corresponding account alias, including account performance, holdings and account-specific warnings. Holdings carry an explicit account ID for exact joins even when account names collide. Asset symbols and names, financial amounts, optional provider data and optional user-entered text remain personal; this is not anonymization and aliases are not stable across downloads. Ordinary dashboard account names and underlying data are unchanged. The v2 JSON adds the holding accountId and privacy flag. A populated production fixture checks the account-name sentinel and cross-section alias consistency; new CI required.

The production A/B AI response validator checks export-local alias formats, unique account and holding IDs, account-name replacement, largest-holding consistency, price coverage identifiers and account-specific warning IDs. It deliberately does not require dashboard/performance account inventories to be identical (dashboard excludes zero-value manual accounts), and retains the legacy baseline v1 validation. V56/V57 production benchmark failures were confirmed at the missing manual-account fixture assertion; V58 introduced an independent synthetic account and passed its main CI. Full candidate benchmark verification is still required.

## Candidate release gate

See [FinanceOS 2.0 release checklist](FINANCEOS_2_RELEASE_CHECKLIST.md). Workflow path coverage now includes preview, recovery, launcher, package-lock and AI alias changes in the production benchmark, and dependency changes in the retirement benchmark. Passing checks on an older commit do not establish readiness of the current candidate. The integration PR remains Draft until the release checks and review are complete.
