# FinanceOS 2.0 roadmap status — historical V66 snapshot and subsequent reviews

For the current #165 non-AI assessment, see the final review addendum below.

Reviewed against the original eight-stage roadmap of 2026-11-30 and integration PR #115 (head d5ed070b359066010239f4feb828698783278d3a, 206 commits, 443 changed files). The percentages are approximate engineering judgments of implemented scope, equally weighted by stage; they are not measured test coverage or release readiness.

| Stage | Approximate implementation | Evidence and remaining work |
|---|---:|---|
| Data Integrity | 75% | Server transaction history, atomic holdings, instrument identity, sync coordinator, backup and recovery. iShares live availability remains unresolved (see XRAY_ISHARES_AVAILABILITY_20261130.md); actual broker history needs reconciliation. |
| Performance Engineering | 80% | Production A/B, SQL extraction, revision caches, risk worker. Further incremental history and decomposition remain. |
| UI/UX 2.0 | 75% | Workspace dashboard, density, OLED/light preview, favorites, privacy, chart controls. Full visual consistency, shortcuts and usability review remain. |
| Portfolio Intelligence | 80% | Benchmark, linked Dietz approximation, risk metrics, drawdown, correlation, stress, FX attribution, limits. Exact TWR and historical look-through depend on evidence coverage. |
| Financial Life Planner | 80% | DCA phases/calendar/evidence, user-input indexation, FIRE scenario library and retirement risk. Automatic inflation feed and unified life goals remain. |
| Advanced Finance | 80% | FIFO, crypto and distribution tax evidence, annual reports, income calendar, broker import fixtures. Actual history and tax-year evidence still need validation. |
| AI Intelligence | 30% | Local opt-in context, aliases, browser and privacy checks. No external model, assistant chat or generated analysis/report yet. |
| Release Engineering | 75% | Stable/Preview separation, pre-upgrade checkpoint, manifest, recovery rehearsal, Windows shortcut creation, release checklist and revision evidence. Full installed updater cycle and explicit release approval remain. |

Equal-weight estimate: 71.875%, rounded to about 72%. No stage is declared fully finished by this assessment. V65 passed all three workflows; V66 was still in progress at review. Prior green revisions do not establish readiness of the current candidate. Keep the integration PR Draft.

## Subsequent implementation: V77

DCA Manager now provides a 3/5/10/20/30-calendar-year contribution projection over explicitly saved phases, including current-year remaining scheduled amounts, future pauses and leap days. It does not simulate market returns or automatically create inflation phases. The original estimate remains a historical approximation; no complete stage is declared. V74/V75 each failed one obsolete source assertion about the old shared issuer-cache expiration variable; updated the test to check current per-fund clock wiring. Their other Node regression tests passed (951 and 954 respectively). V76 and V77 require fresh verification.

## Subsequent implementation: V78

DCA multi-year projection now includes a read-only annual budget growth comparison (−10% to +10%, 0% baseline). The current year remains unchanged; the scenario compounds against the already scheduled annual totals from the next January. This is a hypothetical budget, not per-order rounding, actual inflation, investment return, or saved phases. Invalid or unsafe amounts are withheld. Two regression tests cover compounding, unchanged inputs, pauses, zero/negative growth and validation. V76 failed only the obsolete X-Ray source assertion already corrected in V77; V75 production and risk benchmarks succeeded. New candidate requires CI verification.

## Subsequent implementation: V79

The DCA budget comparison now includes a separate calendar-year purchasing-power model with an adjustable assumed inflation rate (−10% to +20%, default assumption 2%). Each annual nominal budget is deflated to first-year prices before accumulation; the first calendar year is the reference. This is a model of contributions, not actual CPI, individual payment-date deflation or real portfolio wealth. No saved phase or brokerage data is changed. Two tests cover real compounding, equal growth/inflation, zero/negative inflation and validation. V77 Windows CI and retirement benchmark succeeded, confirming the obsolete assertion fix and shortcut-process test at that revision; production benchmark was still running. V78/V79 require fresh verification.

## Subsequent implementation: V80

DCA Manager offers a local CSV download of the annual nominal and real contribution projection, including the reference date/year, annual model growth and assumed inflation on each row. UTF-8 BOM, semicolon delimiter and decimal comma target Czech spreadsheet settings. Only aggregate numeric results and fixed headers/validated date are exported, not names, holdings, transactions or accounts. Invalid assumptions or inconsistent totals disable export. Tests check exact CSV contents and rejected input; the browser download itself is not yet verified by an end-to-end test. V77 passed all three workflows; V78 CI and risk benchmark passed. The new candidate remains Draft.

## Subsequent implementation: V81

Extended the existing populated production Playwright planning-backup check to download the actual DCA CSV after saving the synthetic 260 CZK daily phase. It selects a three-calendar-year horizon, checks that invalid inflation disables export, then downloads with 4% growth and inflation. The check independently derives UTC calendar occurrence counts, nominal/real cents and cumulative differences, validates all 16 fields, BOM and filename, rejects instrument identifiers in the file, and confirms the saved database plan did not change. Candidate-only workspace checks exercise both production fixture sizes; baseline performance measurements are unchanged. Added direct DCA paths to production benchmark triggers. V78 passed all three workflows; V79 CI and risk benchmark passed. The new browser test requires CI confirmation.

## Subsequent implementation: V82

Added the first standalone life-goal funding preview on /plan. User supplies nominal target, reserved balance, planned monthly savings and deadline; the pure calculator counts first-of-month contributions from the next UTC month, computes required savings rounded up to cents, shortfall and completion if within the deadline. The preview does not use or allocate portfolio holdings, assume interest, persist goals, or integrate with the plan backup. Three deterministic tests cover boundaries, rounding, already-funded and invalid goals. This is a foundation rather than a complete unified life-goal manager. V79 CI and risk benchmark passed; V80/V81 checks are still running.

## Subsequent implementation: V83

Life Goals Planner now supports a browser-local versioned library of up to 50 named goals with explicit create/edit/delete controls, strict validation, retained expired deadlines, and stale-write checks modeled on the FIRE library. Malformed or unavailable storage blocks ordinary edits; storage failures are reported. No automatic contributions or shared balance allocation. Database plan backup integration is deliberately deferred to a separate change, and the UI explicitly discloses the current local-only persistence. The stale check is not atomic across tabs. Three regression tests cover library mutations, validation and storage failures. V79/V80 passed all workflows; V81/V82 CI and risk benchmark passed, production verification pending.

## Subsequent implementation: V84

Life goals are now an optional canonical v1 investment-plan snapshot field, participating in explicit SQLite backup/restore and opt-in session autosave. Empty libraries preserve legacy snapshot shape; invalid libraries fail closed. Restoring an older snapshot without goals explicitly clears them after confirmation, as with FIRE. LocalStorage restore across multiple keys is not atomic; preflight checks both strict libraries and reports potential partial failure. SQLite writes retain existing revision protection. Added database round-trip tests and extended populated browser backup coverage with a synthetic goal. V81/V82 production checks failed at the DCA horizon locator; the select now has an explicit accessible name and the test uses it. No successful download is claimed until new production checks pass.

## Subsequent implementation: V85

Added a combined life-goal overview and upcoming 12 monthly deposit schedule with optional temporary user-entered budget, over-budget count, and independently calculated uncovered amounts (no cross-goal netting). Past deadlines are counted separately; scheduled payments continue through the goal deadline even when its target is already covered, matching the individual preview. No account balances, DCA, FIRE, or expenses are implicitly used. The scenario budget is not persisted. Two tests cover overlapping deadlines, surplus isolation, overdue goals, optional/zero limits, and terminal calendar bounds. V83 CI and risk benchmark passed; V84 still running at review.

## Subsequent implementation: V86

Life-goal records support an optional high/normal/low priority, with normal omitted in canonical v1 records to preserve legacy backup shape. The temporary combined budget can now run a deterministic 12-month allocation scenario: priority, deadline, ID; capped by the saved monthly contribution, remaining target and current-month budget. Funding stops after deadline or target completion, unallocated money remains unused, and no existing reserves are transferred or plans edited. This is a greedy scenario, not a deadline-optimal solver. Three tests cover backward compatibility, ordering, caps and zero/invalid budgets. V83 CI and risk benchmark passed; its production benchmark failed at the same DCA horizon selector as V81/V82, addressed in V84. New verification pending.

## Subsequent implementation: V87

Added a shared monthly DCA and life-goal commitment overview for the next 12 full UTC calendar months, optional total budget, peak month, and over-budget count. It uses saved phases and goal deadlines rather than approximate monthly DCA averages. Explicitly assumes the two streams are distinct; FIRE and allocation-plan contributions are excluded to avoid automatic double-counting. Does not detect shared earmarked funds or allocate actual balances. Two deterministic tests cover leap year, phases, deadlines, calendar rollover, missing/zero budget and malformed phases. V84 and V85 CI and risk benchmarks passed; production verification pending.

## Subsequent implementation: V88

Expanded the populated production Playwright planning check to edit a restored life goal, create a second goal with a different priority, verify opt-in session autosave and preservation of the other snapshot groups, independently assert priority allocations and the combined DCA/goal monthly total, then delete the second goal and verify persistence after reload. Model inputs must not alter the stored plan. Added an explicit accessible name for the priority select. The synthetic goals use a 2090 deadline to exercise a full 12-month horizon in current CI. V84–V86 CI and retirement benchmark succeeded, with production runs pending; V87/V88 need fresh verification. Browser execution is not yet confirmed.

## Subsequent implementation: V89

Added on-demand local deterministic analyst findings on /analyst, with a local-only no-store endpoint. Five findings cover positive-position concentration, freshness, reconciliation warnings, performance evidence and recent savings rate. Uses existing calculations without requesting history series, recent transaction details or cash-flow labels; the response contains fixed text and numerical aggregates, not account names or provider error messages. No external model, recommendations, or API credentials. Concentration 25% is an explicitly disclosed screening threshold, not a portfolio limit. Three deterministic tests cover absent and incomplete evidence. V84–V87 passed CI and retirement benchmark; production runs pending. V88/V89 require fresh verification.

## Subsequent implementation: V90

AI context diagnostics now project only explicit fields and fixed summaries for known warnings; unknown and connection IDs receive export-local warning aliases. Original titles, details and additional fields are never forwarded by the warning projector, including when provider details are opted in (that separate section has its own contract). This deliberately removes diagnostic free-text detail from the export; local diagnostics remain available. Added a plain-text download of the already-rendered local analysis, with receipt time and scope caveats; no additional financial queries or external AI model. Two tests cover diagnostic redaction and report contents. V84–V86 passed all workflows; V87/V88 CI and retirement benchmark passed, production pending at review. New candidate requires CI and browser verification.

## Subsequent implementation: V91

Added a candidate-only production browser check of the on-demand local analyst on both benchmark sizes. An independent read-only SQL query computes positive-position concentration. The test rejects a cross-origin request, checks no-store/nosniff headers, verifies exact finding structure and rendered text, and downloads the real TXT report to compare against those findings. Checks synthetic account/asset/transaction identifiers and names are absent; this is targeted privacy regression evidence, not proof of anonymization or absence of all sensitive data. The test does not alter the fixture and does not change baseline timed routes. V87–V89 passed all three workflows; V90 CI and risk benchmark passed, production pending at review. V91 requires production execution.

## Subsequent implementation: V92

Added four fixed analyst questions over the exact existing local report: evidence quality, position concentration, performance coverage and savings rate. The response preserves the original findings, distinguishes unavailable evidence from warnings, and links to local evidence screens with fixed verification steps where applicable. Question switching does not recompute or send data; TXT remains the complete report. No arbitrary natural-language chat or external model. Two tests cover exact finding selection, unknown questions, missing evidence and mixed statuses; production browser check exercises question switching and full-report download. V90 all workflows green; V91 risk benchmark passed, CI/production pending at review. New candidate requires verification.

## Subsequent implementation: V93

Added a minimal question-specific AI handoff prepared from the already-rendered local analysis. Only the chosen question and relevant findings are included; no new query, provider payload or unrelated evidence. The exact JSON is previewed before explicit clipboard approval; approval is reset on question change, hiding or recomputing the report. No external API or automatic transmission. The handoff remains personal financial information. Added a unit test and browser coverage of preview scope, consent reset and no repeated analyst request. Actual clipboard write is not exercised by the browser test. V91 passed all three workflows; V92 CI and risk passed, production pending at review.

## Subsequent implementation: V94

Strict browser-boundary validation of local analysis v1 requires exactly the five canonical ordered findings, their known titles and statuses, bounded nonempty single-line detail strings and no extra fields. TXT export and question/handoff builders also reject invalid reports. Added malformed response tests, including a real browser route interception verifying previous findings and sharing controls are removed, then a valid request recovers the screen. This validates structure, not the truth or privacy of arbitrary detail text. V92 passed all workflows; V93 retirement benchmark passed, CI/production pending at review. New candidate requires verification.

## Subsequent implementation: V95

First optional actual model adapter: Ollama POST /api/chat at the fixed loopback address 127.0.0.1:11434, with a constant synthetic arithmetic prompt only. Disabled unless FINANCEOS_LOCAL_MODEL_ENABLED=1 and FINANCEOS_LOCAL_MODEL is valid; no arbitrary URL, tool calls, auto-install/pull, actual portfolio input or cloud fallback. Finite timeout, response stream byte limit, exact model/completion validation, bounded output and sanitized error. UI shows the expected arithmetic answer separately from unverified model output. Setup requires a separately installed local model and disabling Ollama cloud features (OLLAMA_NO_CLOUD=1; official docs https://docs.ollama.com/faq and https://docs.ollama.com/api/chat). A loopback service is not independently attested offline, so real financial data is intentionally not connected yet. Three unit tests use mocked responses, no live model run. V93 CI and retirement benchmark succeeded; V94 checks pending at review.

## Subsequent implementation: V96

Candidate production benchmark now starts its own HTTP fixture on the fixed Ollama loopback port before enabling the experimental probe, in an isolated temporary app profile. A port collision fails the test rather than sending requests to an existing service. Tests disabled configuration, cross-origin rejection, exact outbound synthetic payload even with unrelated request body, sanitized upstream errors, truncated completion, blocked redirect and successful recovery. All ordinary benchmark server processes explicitly disable the local-model feature regardless of inherited shell settings. No model weights or actual inference, personal data or external requests. V93 passed all workflows; V94 CI and retirement benchmark passed, production pending at review; V95/V96 require verification.

## Subsequent implementation: V97

Extended the fixed loopback model probe with a separate allowlisted synthetic portfolio scenario using Ollama JSON schema format (official https://docs.ollama.com/capabilities/structured-outputs). Requires a bounded summary and exactly the two known fictional evidence identifiers, rejects unknown/duplicate/missing citations and extra fields. UI displays model output alongside source evidence, explicitly not a semantic verification of the answer. Same opt-in, shared concurrency guard, bounded response and redirect policy; no actual portfolio or arbitrary prompts. Unit and production HTTP fixture tests cover structured responses and invalid references. V95 CI and retirement benchmark passed, production pending; V96 all checks pending at review. Actual Ollama inference remains unverified.

## Subsequent implementation: V98

Added separately enabled experimental model analysis of actual selected local findings, disabled by default and in Preview. Requires FINANCEOS_LOCAL_MODEL_ENABLED=1 and FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA=1, configured non-cloud-named model, exact preview and separate one-shot consent. Server reads a bounded JSON approval, recomputes local evidence, rebuilds canonical scoped handoff and rejects changed content/model before any model request. The only financial input sent to fixed loopback Ollama is the approved JSON. Structured output requires the selected evidence identifiers, not semantic verification. UI warns that loopback does not establish offline behavior; only use a trusted installation with cloud disabled. No automatic transfer or persistence, no actual inference performed in development. Added opt-in and payload tests; production verification pending. V94 all workflows green; V95–V96 CI and risk passed, production pending; V97 pending at review.

## Subsequent implementation: V99

Extended the isolated loopback HTTP fixture with a separately seeded synthetic financial profile, checking the independent financial opt-in, Preview rejection, same-origin policy, malformed or unconfirmed approval, exact approved request body, invalid model citations, stale evidence after a database change, and fresh approval recovery. Ordinary benchmark child processes explicitly disable financial-data model access even if inherited from the shell. Clarified that the synthetic probe panel, not the entire application, sends fictional examples only. No live model inference or personal data used. V95–V96 passed all workflows; V97 CI/risk passed and production pending; V98 pending at review. New test still requires CI execution.

## Subsequent implementation: V100

Approved model result rendering now validates the exact selected evidence IDs, response shape, model identity and summary length in the browser as well as on the server. Original approved evidence is displayed alongside untrusted generated text. Requests can be canceled locally and are aborted on panel unmount; late completions cannot overwrite a newer request. Cancellation does not retract already transmitted data or guarantee upstream computation stopped. A new unit test and isolated production Playwright scenario verify consent reset when hiding the preview, one-shot UI confirmation, real HTTP request and rendered evidence. V97 passed all workflows; V98 CI/risk passed, production pending; V99 pending at review. Actual Ollama inference remains unverified.

## Subsequent implementation: V101

Added short-lived, process-local single-use grants for the explicitly confirmed model handoff. Authorization validates canonical current evidence without calling the model, then issues an unpredictable 256-bit token bound to SHA-256 of exact model and handoff, expiring after 60 seconds. At most 64 outstanding grants; expired grants pruned; no financial report retained in registry. Execution consumes the grant before revalidating evidence and calling the model; failed/mismatched/replayed grants cannot be reused. UI obtains authorization only on explicit submit; cancellation before execution prevents further client request. This prevents accidental replay, not a malicious trusted local client creating fresh approvals. Restart invalidates grants; no cross-process guarantee is claimed. Unit and production HTTP tests cover expiry, capacity, scope, replay after success/failure, and stale evidence. V98/V99 CI and risk passed, production pending; V100 checks pending at review. Actual inference still unverified.

## Subsequent implementation: V102

Fixed stale life-goal editing: the form captures the original canonical record, then compares it against fresh browser storage at save/delete time. Concurrent changes to the same goal or its removal are rejected; unrelated goal changes are preserved. New-goal collisions are rejected; successful saves update the baseline. Reset restores the default deadline, and the total shortfall label now refers to all non-overdue goals. Added regression coverage of conflicting edits/deletions and unrelated updates. LocalStorage read/compare/write remains non-atomic across tabs; this is optimistic conflict detection, not a transaction. V98 passed all workflows; V99 CI/risk passed, production pending; V100 risk passed, CI/production pending; V101 pending at review.

## Subsequent implementation: V103

Extended the production Playwright planning scenario to exercise two real same-origin tabs sharing browser storage. Verifies a stale draft cannot overwrite a concurrent reserved-balance update, unrelated goal creation survives a later save, and deletion cannot be undone by stale editing. Checks localStorage and database autosave parity and restores the synthetic state for existing backup assertions. This tests optimistic conflict detection, not atomic multi-tab transactions. V99 passed all workflows; V100/V101 CI and risk passed, production pending; V102 checks pending at review. New browser scenario requires CI verification.

## Subsequent implementation: V104

Added a conservative integer-cent precision bound (2^52−1 cents, plus exact cent round-trip check) to multi-year DCA projection, growth and purchasing-power scenarios and CSV validation. Extreme cumulative plans are rejected rather than displayed with lost cent resolution; the planner keeps saved phases intact, allows a shorter horizon and suppresses invalid forecast/export. Annual calendar totals remain bounded by existing phase limits. Scenario percentage calculations are floating-point approximations, not arbitrary-precision decimal arithmetic. Regression tests exercise 500 maximum-size phases, independent integer-cent annual/cumulative oracle and refusal above the bound. V100/V101 CI and risk passed, production pending; V102 risk passed, CI/production pending; V103 pending at review. New candidate requires CI verification.

## Subsequent implementation: V105

V103 production benchmark failed at the database assertion: actual reserved balance remained 20,000 CZK, while the test incorrectly expected the secondary tab's 23,000 CZK. The existing session autosave policy intentionally pauses on cross-tab storage events. Local conflict protection had already succeeded. Corrected the test, not the safety policy: assert unchanged backup/revision during cross-tab edits, confirm blocked state via client navigation, refuse resume until manual reconciliation, explicitly save the local copy, restore synthetic test state and re-enable autosave. Replaced asynchronous browser polling of backup with awaited Node-side requests. V101 all workflows passed; V103 CI and risk passed but production failed as described; V100/V102 production and V104 checks were pending at review. New candidate requires CI verification.

## Subsequent implementation: V106

Expanded DCA annual calendar navigation to the union of the loaded evidence window, valid saved phase years, selected multi-year projection horizon, and currently selected year. Calendar remains bounded to 1900–2200; removing a phase does not suddenly discard the selected year. Both annual selectors share the same options. Explicit UI notices distinguish future plans, historical years outside the loaded query, current partial-year evidence, and loaded but potentially incomplete historical evidence. No database query expansion or history fabrication. Added two unit tests for long-range phases, selection retention, calendar boundaries and evidence classifications. V100–V102 passed all workflows; V104 CI/risk passed, production pending; V105 checks pending at review. New candidate requires verification.

## Subsequent implementation: V107

Added real browser coverage of extended DCA calendar navigation. Selects a distant year in a 30-year horizon, checks both synchronized annual selectors, all 12 month values against independent UTC day counts for the fixture's daily phase, annual totals, no due amount and missing (not zero) purchase evidence. Shortening the horizon retains the selected year until navigation away. Verifies local phases and the full database backup revision remain unchanged. V104 CI/risk passed, production failed on the same obsolete cross-tab backup expectation already addressed in V105; V105 risk passed with other checks pending, V106 checks pending at review. New browser test requires CI execution.

## Subsequent implementation: V108

Unified automatic X-Ray issuer identity-only role validation across incoming rows, retained fallbacks and IndexedDB snapshots. Reject mismatched owned/reference groups, non-boolean role flags, and mixed-role fallbacks; independent reconciliation retains only role-compatible previous data while valid unrelated funds continue. Regression tests cover both directions, malformed flags, per-fund isolation and mixed fallbacks. This protects semantic role integrity, not the availability of the official iShares feed. V105/V106 CI and risk passed, production pending; V107 checks pending at review. New candidate requires CI verification.

## Subsequent implementation: V109

Issuer coverage presentation now derives used date, source and row count from the composition actually passed to X-Ray, not last-attempt metadata. Separates fresh download, server cache, retained fallback, date regression and missing data; issue counters and detail statuses use the same classification. Shows attempted response date and status separately, labels fallback source links as last-response links, and restricts link rendering to HTTPS. Display clock refreshes each minute and on window focus without new downloads or cache writes; this does not implement in-memory eviction. Regression tests cover stale/older attempts, server cache, missing data, complete outage and elapsed time. V105 passed all workflows, V106/V107 CI/risk passed and production pending, V108 risk passed with other checks pending. New candidate requires CI verification. Official iShares feed availability is not resolved.

## Subsequent implementation: V110

Applied per-fund 60-day snapshot expiry during an open X-Ray session, before reconciliation and on failed refresh, periodic clock update and focus. Expired groups are removed from the actual composition passed to exposure calculations and their displayed metadata becomes an error; other groups retain their exact clocks. Snapshot clocks are built before publishing new rows so malformed timing cannot detach exposure from expiry. The timer performs no network or IndexedDB writes; persisted snapshots continue to be filtered on load. Unit coverage includes exact boundary, legacy records, missing clocks, immutable input, repeated expiry and conserved portfolio denominator with increased unallocated exposure. V107 passed all workflows; V106/V108 CI and risk passed, production pending; V109 pending at review. New candidate requires CI verification. No live iShares repair or browser background-timer precision guarantee.

## Subsequent implementation: V111

Added a small-profile production browser scenario using isolated browser storage and intercepted synthetic holdings/issuer API responses. Checks server-cache origin, rejected older composition, upstream outage, per-fund expiry via controlled browser clock/focus without an issuer request, exact independent CZK exposure totals and denominator conservation, then successful recovery. No database changes, actual upstream calls or real account data. V106/V108 passed all workflows; V109 CI/risk passed, production pending; V110 pending at review. New browser scenario requires CI verification; no live iShares fix.

## V112 roadmap re-assessment (reviewed V111 head d7b1a2911a358602e54761a2789879ca5ddf68aa)

Compared against the original eight-stage roadmap and previous V66/V67 assessment. 251 PR commits, 478 changed files at review. Approximate equally weighted implemented scope: 80%, up from about 72%; not measured coverage, effort remaining or release readiness.

| Stage | Estimate | Main remaining scope |
|---|---:|---|
| Data Integrity | 85% | Live iShares availability; actual broker-history reconciliation |
| Performance Engineering | 80% | Further incremental history, decomposition and measured regressions |
| UI/UX 2.0 | 75% | Visual consistency, themes, shortcuts, usability |
| Portfolio Intelligence | 80% | Exact TWR where evidence allows; historical exposures |
| Financial Life Planner | 90% | Verified automatic inflation source; deeper goal/FIRE integration |
| Advanced Finance | 80% | Actual provider/tax evidence and remaining integrations |
| AI Intelligence | 70% | Actual offline Ollama inference, free conversation, period-change analysis, intelligent alerts |
| Release Engineering | 80% | Real disposable Windows installed updater/migration rehearsal, final evidence and approval |

V109 and V110 completed all three workflows; V111 CI/risk passed and production was in progress at review. No release approval. V112 additionally validates the original server-cache download timestamp during per-fund reconciliation using the same clock function as cache construction, isolating a malformed fund without suppressing valid updates or renewing retained clocks. Added regression test; new candidate needs CI. The estimate does not remove any original roadmap items or claim live issuer/model verification.

## Subsequent implementation: V113

Added a bundled, manually verified official Czech annual CPI reference (2020–2025) using the December column of section 1 of https://csu.gov.cz/statistika/mira_inflace, DataStat dataset CEN0101H, indicator 6134J06. 2025 annual average 2.5% published 2026-01-13; snapshot conservatively available only from that date. Not December year-on-year CPI, HICP, forecast or live automatic feed. DCA indexation offers explicit copy into the existing editable rate input, without modifying saved phases; separate confirmation still required. Source/year displayed during preview, existing phase schema stores resulting amount/date but not CPI provenance. Tests verify official reference values, temporal cutoff, invalid dates, snapshot isolation and independent 250 CZK × 1.025 = 256.25 CZK preview. Automated official feed discovery/verification and durable provenance remain open; no invented 2026 rate. V111 CI/risk passed, production pending; V112 checks pending at review. New candidate requires CI verification.

## Subsequent implementation: V114

Added optional immutable calculation metadata to DCA phases: base phase date/amount, rate, rounding increment, preview as-of and manual or fixed 2020–2025 ČSÚ snapshot reference. Historical arithmetic and official reference rate are validated during canonical normalization, including v1 database backup validation; legacy phases retain their exact shape. The historical base phase need not still exist. A subsequent manual amount/frequency edit removes stale calculation metadata; unchanged edits preserve it. Preview continues requiring explicit confirmation, future phase date, and no trade execution. Tests cover legacy and backup round-trip, historical reference mismatch, malformed metadata, new manual indexation and immutable prior phases. Official rates cross-checked against ČSÚ public tables. No automatic feed or cryptographic proof of user intent; source metadata is user-local evidence. V111 all workflows passed, V112 CI/risk passed with production pending, V113 checks pending at review. New candidate requires CI verification.

## Subsequent implementation: V115

Extended the production planning browser scenario with explicit 2025 annual CPI selection, independent 260 CZK × 1.025 = 266.50 CZK phase calculation, unchanged backup before confirmation, exact local storage and database autosave metadata, manual amount edit clearing provenance with autosave disabled, and actual UI restore from the database recovering the original provenance. Prior calendar/goal checks remain unchanged. V112 passed all workflows; V113 CI and risk passed, production pending; V114 risk passed, CI/production pending at review. New browser scenario needs CI verification. No live CPI feed yet.

## Subsequent implementation: V116

V114 and V115 Windows CI failed at lint, before regression tests, because the new malformed-provenance test loop had a missing closing array bracket (tests/dca-summary-indexation.test.mjs:177). Rewrote the cases as an explicitly named multiline array, preserving every negative assertion. V113 passed all three workflows; V114/V115 retirement risk passed and production remained pending at review. This correction changes only the test and documentation; no feature or validation is disabled. New candidate still requires full CI and the production browser CPI scenario. Automatic CPI feed work is deferred until the regression is addressed.

## Subsequent implementation: V117

V115 production benchmark failed on the exact implicit label locator for the rounding select (30-second timeout, benchmark-planning-backup.mjs:340), before confirming the indexed phase. Added an explicit accessible name to the rounding combobox and selected it by role in Playwright. No arithmetic or assertions removed. V114 production/risk passed but Windows CI failed on the syntax error addressed in V116; V115 risk passed, CI and production failed for the two identified test defects. V116 workflows were in progress at review. New candidate requires CI and actual browser round-trip verification. Automatic CPI feed remains open.

## Subsequent implementation: V118

Official DataStat documentation https://csu.gov.cz/zakladni-informace-pro-pouziti-api-datastatu confirms public catalog endpoints and single-value API; dataset page https://data.csu.gov.cz/datastat/info/SADA/CEN0101H identifies annual-average CPI indicator 6134J06. Direct catalog JSON was inaccessible through the research tool, so exact response schema and dimension codes are not yet verified. Added standalone `node scripts/inspect-csu-cpi-catalog.mjs` diagnostic for four fixed official metadata endpoints, bounded streaming JSON, timeouts, redirect refusal, projected metadata and sanitized errors. No financial database, credentials, rate ingestion or UI change. Tests use synthetic responses and cover endpoint isolation and limits. Run the diagnostic from a network that can access DataStat before designing the production adapter. V116 CI/risk passed, production pending; V117 checks in progress at review. New candidate needs CI; automatic CPI feed remains open.

## Subsequent implementation: V119

Added an isolated public-data diagnostic GitHub Actions workflow (`.github/workflows/csu-cpi-diagnostic.yml`) to run the V118 script on a hosted Linux network. It uses read-only repository permission, no persisted checkout credentials, no npm installation, no account database, and uploads only the bounded projected public catalog report. Triggered by pushes changing the script/workflow on the integration branch, plus manual dispatch where available; unrelated commits do not trigger it. Upstream HTTP/network/validation failures are recorded as diagnostic outcomes, not treated as successful data ingestion or required release checks. Official API documentation and dataset identity rechecked at https://csu.gov.cz/zakladni-informace-pro-pouziti-api-datastatu and https://data.csu.gov.cz/datastat/info/SADA/CEN0101H; direct JSON remained inaccessible through the web research environment. V116 CI/risk passed, production failed on the already-addressed rounding locator; V117 CI/risk passed, production pending; V118 risk passed, other checks pending. The hosted diagnostic has not yet run at this review; schema and live availability are still unverified. No automatic import or release authorization.

## Subsequent implementation: V120

V117 passed all three workflows, confirming the corrected CPI browser autosave/restore scenario. V116 production failed on the old rounding locator, already fixed by V117. V118 CI/risk passed, production pending; V119 three main workflows pending. The GitHub review connector exposes PR-triggered workflow runs only, so the prior push-triggered public diagnostic cannot be inspected through that connector. Changed its trigger to PR events for #115 (or manual dispatch if available), added synchronize-event before/head comparison to avoid public requests for unrelated updates, and included bounded serialized public metadata in the job log in addition to the artifact. Missing revisions skip public requests rather than guessing. The official ČSÚ documentation and dataset page were rechecked; direct catalog JSON is still unavailable through web research. Live response and automatic rate ingestion remain unverified. No application behavior changed or release authorized.

## Subsequent implementation: V121

Live V120 [public diagnostic run 46732302280](https://github.com/Jasmetk0/FinanceOS/actions/runs/46732302280), job 142946694640, returned HTTP 200 on all four catalog endpoints. The actual metadata identifies CEN0101H v1, indicator 6134J06 (Průměrná roční míra inflace), time dimension CasR and territory Uz0, and predefined selection CEN0101HT01 (annual rate), distinct from CEN0101HT02 (monthly). Official documentation https://csu.gov.cz/zakladni-informace-pro-pouziti-api-datastatu confirms GET /api/dotaz/v1/data/vybery/{selection} JSON-stat. Direct web access to the data URL failed, so V121 adds a fifth fixed public request on the working hosted network. Report v2 projects bounded JSON-stat root, dimensions, category indexes/labels/units, numeric values and status evidence; synthetic tests exercise dense values. This is diagnostic only, not a validated annual series or automatic ingestion. Existing workflow guard still prevents requests on unrelated commits. V118/V119 CI and risk passed, production pending; V120 diagnostic passed, three main checks pending at review. New candidate and annual-table response require verification. No financial data is sent.


## 2026-12-03 non-AI completion review

Reviewed #149 exact head `28446ca9d8dceb5c4239d09aa438fdca1f436683` (all five checks green) and #150 exact head `285cee95a4f09857605fb5164b2e264905d3be30` (targeted workflow green, full integration #151 in progress). User requested finishing non-AI scope before further AI development. Estimates are engineering judgments, equally weighted across seven stages, not measured coverage, remaining hours or release authorization.

| Stage | Estimated implemented scope | Remaining priority |
|---|---:|---|
| Data Integrity | 90% | Actual broker statement reconciliation and unresolved iShares availability |
| Performance Engineering | 88% | Measured history scalability and further bounded-memory paths |
| UI/UX 2.0 | 90% | Human visual/accessibility and workflow acceptance |
| Portfolio Intelligence | 92% | Exact valuation/return evidence and historical look-through gaps |
| Financial Life Planner | 95% | End-to-end human validation of goals, CPI and retirement assumptions |
| Advanced Finance | 94% | Real provider evidence, tax scope and remaining date/coverage checks |
| Release Engineering | 95% | Actual private backup/restore and interactive Windows acceptance |

Average 92%. The deferred AI stage is excluded, not declared complete. Latest verified integrated source #149 includes the dependency audit fixes, portfolio evidence, annual and tax calendar integrity, and report navigation. #150 annual streaming at 500k synthetic transactions: median 1510.516 to 1101.342 ms, peak process RSS 598536 to 124220 KiB, exact report hashes at all three fixture sizes. New history cursor candidate is not yet measured. Release readiness is separate: no real-profile migration, no actual broker reconciliation, no live iShares fix and no release approval inferred. See release checklist addendum.

## 2026-12-03 integrated candidate #165 and performance review

The non-AI completion scope remains seven stages. #165 includes the frozen #159 integration, duplicate-identity guards for annual gross-sale/distribution evidence, offline private Trading 212 statement comparison preparation and income calendar/YTD validation with browser recovery. At review #165 had four of nine workflows green and five in progress. #159 remains the known green fallback. See the latest [release evidence](FINANCEOS_2_RELEASE_CHECKLIST.md).

| Stage | Approximate implementation | Open priority |
|---|---:|---|
| Data Integrity | 92% | Private broker reconciliation, iShares availability |
| Performance Engineering | 93% | Final mixed-workload review, modest isolated RSS increase |
| UI/UX 2.0 | 90% | Human acceptance and accessibility |
| Portfolio Intelligence | 92% | Valuation/return coverage and historical look-through gaps |
| Financial Life Planner | 95% | Realistic owner validation of inputs and assumptions |
| Advanced Finance | 95% | Actual provider/tax evidence reconciliation |
| Release Engineering | 95% | Exact-head checks and disposable Windows/private recovery acceptance |

Equal-weight estimate 93.1%, not measured coverage, remaining hours or Stable readiness. Additional AI stage remains deferred. The #164 isolated investment benchmark (run 47159410871, three independent first-page samples per build/profile) showed lower first and warm medians but higher sampled RSS; it did not reproduce the earlier shared-process slowdown. This is diagnostic evidence on #163, not #165, and does not justify a universal speed claim or speculative database migration. Focus on existing correctness and release gates rather than introducing unnecessary new functionality. No real profile accessed or migrated.


## Subsequent verification

#165 completed all nine workflows and 1170/1170 Windows regression tests. #168 targeted count reuse passed six tests and showed identical full result objects with lower unfiltered SQL/JS median latency on both fixture sizes. See the latest release checklist addendum for mixed production results and limitations. No new completion percentage is inferred solely from passing tests. #167 browser verification remains pending; all private acceptance gates remain open.
