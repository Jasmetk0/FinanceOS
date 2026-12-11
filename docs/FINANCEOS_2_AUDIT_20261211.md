# FinanceOS 2.0 — full source audit and integrity repairs, 2026-12-11

## Candidate and scope

This audit starts from `buuk` commit `e3e54a4c3f367812a5773d55c2816396b745e32f`
and is integrated in [PR #327](https://github.com/Jasmetk0/FinanceOS/pull/327).
The original tree contains 1,262 tracked files and about 105,000 source lines.
The exact inventory for each tested revision is produced by `npm run audit:source`.
It includes every tracked path, byte count and SHA-256, with separate code/text/binary classifications.

**Whole-tree coverage and manual review are different evidence.** Every tracked file is
inventoried. Every JavaScript/TypeScript source is parsed and its literal local imports
are resolved, every JSON/YAML file is parsed, and separate CI steps parse Python and
PowerShell sources. Manual review follows data producers through storage, calculations
and product views, with deeper review of financial integrity, startup, persistence and
local AI boundaries. This does not claim that every line has received independent
manual review or that passing tests proves the absence of all defects.

| Area | Work performed |
| --- | --- |
| App, API and components | Full frontend text inventory and import scans; targeted manual review of navigation, persistence and import flows; real browser regressions for affected workflows. |
| Financial server and shared calculations | Provider pagination and payloads, account/holding consistency, cash classifications, performance, XIRR, historical completeness, valuation evidence, simulator and X-Ray paths. |
| Runtime and data | Database repairs, repository writes, backup/restore/checkpoints, credentials, local request checks, Windows launcher/bootstrap/background tasks and both PowerShell runtimes. |
| Local AI and training | Scoped evidence and consent boundaries, runtime loaders, evaluation/model identity gates and training entry points; complete existing Python regression discovery and isolated CPU smoke. |
| Tests, scripts and configuration | All tracked JS/TS/JSON/YAML sources checked, existing Node regression suite, production fixtures, Windows checks and the existing comparative benchmarks. |

## Confirmed defects and changes

### Trading 212: incomplete snapshots and partial writes

An empty/incomplete account summary could be interpreted as valid zeros. Account
writes also preceded asynchronous holding conversions, allowing a later failure
to leave a new balance with old holdings.

The new account guard validates the fields actually consumed by the integration.
All holding values and FX conversions are prepared before the synchronous database
savepoint commits the account, assets and replacement holdings together. Invalid
provider data or a write failure preserves the previous committed state.

The official [account summary contract](https://docs.trading212.com/api/accounts/getaccountsummary)
was checked for the response fields and types. Regression fixtures exercise
incomplete summaries, conversion failures, late SQLite failures and successful retry.

### Trading 212: timestamp-wide currency-conversion classification

The old repair found a plausible conversion pair and changed every deposit/withdrawal
at its timestamp. An unrelated cash movement could become an internal transfer.

The replacement requires a unique opposite-currency pair and updates only those two
transaction IDs. It retains compatibility with signed and unsigned withdrawal
magnitudes and rejects nonfinite/zero values.

Historical recovery is deliberately limited to rows provably produced by the old
coarse-feed inference: provider, inferred-transfer classification, old reference,
raw provider ID, original event type, timestamp, currency and native amount must all
agree. Rich card-export evidence is excluded. Classification is restored and
re-evaluated in one savepoint; dates, amounts and original payloads are preserved.
Coarse deposits return to unclassified status because the coarse event alone cannot
prove whether the movement was an owner contribution or a reward.

### Kraken: complete cursor pagination and checkpoint upgrade

The former collector treated `count` as a stable total. The current Kraken contract
explicitly says it is not a total, so a response could terminate history early or
produce an erroneous incompleteness failure.

Both [TradesHistory](https://docs.kraken.com/api-reference/account-data/get-trades-history)
and [Ledgers](https://docs.kraken.com/api-reference/account-data/get-ledgers-info)
were checked against their official documentation on 2026-12-11. The integration
requests cursor pagination and follows `cursor.next` until exhaustion. It rejects
duplicate entries, repeated cursors, empty nonterminal pages, malformed responses
and unbounded traversal. Observed row counts are separate from an unknown provider total.

A known-page shortcut is explicitly an incremental scan. Old count-based full-audit
checkpoints are invalidated with a versioned contract, requiring a new full cursor
scan before a new completion marker is written. Existing ledger rows are retained.

### Kraken: malformed balances and unavailable quotes

Current-value ingestion must distinguish absent/malformed provider evidence from a
valid zero balance. Nonfinite numeric inputs, missing markets or unusable quotes
must not replace a previously valid account with zero-value holdings.

The integration stages external reads and converted values before committing the
financial state. Failure fixtures cover malformed balances/quotes and late database
failure in addition to history pagination. Detailed assertions live beside the
Kraken production import fixture.

### Phantom: partial values cannot imply complete performance

A wallet may contain priced SOL and unsupported/unpriced tokens. The stored known
subtotal is useful, but it does not establish the full account value.

An explicit complete valuation and empty unpriced-token list are now required for
Phantom completeness. Account and portfolio return calculations remain unavailable
while valuation is partial, instead of manufacturing a loss from the known subset.
Dashboard/account views disclose that the displayed value is incomplete.

Daily provider snapshots retain `partial` versus `verified` quality. Older Phantom
snapshots whose recorded evidence cannot establish completeness are downgraded
without changing their values or raw metadata. A later complete day does not
retroactively verify a partial day.

Selected-position AI evidence also distinguishes an unpriced holding's stored zero
from a known zero value. Quantities remain available; absent/contradictory pricing
evidence does not become a monetary fact or P/L assertion.

### Investown: duplicate IDs and double currency conversion

A mapped import could count two identical provider-ID rows twice in its preview
and account balance but store only one transaction. Duplicate explicit IDs are now
deduplicated before accounting; conflicting contents for one ID reject the import.
Anonymous identical movements keep their intended multiplicity.

Wallet movements and project principal are now accumulated in their own native
currencies. One current rate per currency values the account; historical transaction
CZK amounts remain historical evidence. For example, EUR 100 at CZK 25/EUR now means
CZK 2,500 instead of converting an already converted CZK 2,500 a second time.
Manual account-currency totals are also converted once. Conflicting currencies
inside one project reject before writes. The real producer/SQLite fixture checks
duplicates, conflicts, mixed EUR/USD balances, project holdings, overrides and
restoration of the original native CZK import. Native account P/L preserves native
movements instead of reversing historical CZK through today's rate. Native cumulative
history refuses mixed-currency stored rows before writing unverified historical snapshots.

### Mintos: zero opening cash does not establish a complete investment history

A statement beginning with zero wallet cash can still omit outstanding investments
and older owner deposits. The earlier inference could turn an interest-only excerpt
into an apparently complete account with a fabricated total and return.

Full-history reconstruction now requires an explicit declaration that all statements
from account opening are present, as well as native statement continuity, zero
opening cash, supported movement types and compatible principal history. A declaration
alone cannot override an interest/principal movement without its opening investment.
Promotion-funded accounts do not require a fictitious first deposit.

Partial statements require a supplied current total. The current value stays usable,
while unknown opening positions remain unclassified instead of becoming reconstructed
holdings. Period transactions and their income remain available; partial statements
do not create verified historical account valuations. A balance-only update commits
the account and removal of unsupported current positions together, marks unknown
invested value as unclassified, and preserves earlier transactions and snapshots.
A forced late SQLite failure verifies rollback of that entire balance update.

Valuation completeness and capital-history completeness are separate fields.
Account, portfolio and historical-chart profit/return are withheld when capital
history is missing, even if a manual current total is known. The UI explains the
missing history and labels the known contribution subset.

Legacy imports whose old zero-cash inference claimed full history receive an
idempotent evidence repair: completeness/status flags and affected provider snapshot
quality are downgraded. Monetary columns, transactions and stored holdings are
preserved. Existing imports that demonstrably required a manual total keep that
current-value evidence. No guessed historical balance or opening deposit is added.

A targeted account-detail follow-up also applies capital-history completeness to
that account's own chart, daily profit/return columns and cash-flow coverage flags.
A verified price snapshot proves a value, not the opening principal. Regression
fixtures include a real verified snapshot and a known deposit, verify that both
remain visible with unsupported returns withheld, and restore the return only when
the complete-history evidence is present. Transaction gaps retain their existing
date-sensitive behavior.

### XIRR: numerical scale independence

The previous absolute NPV stopping tolerance depended on the magnitude of the cash
flows. Scaling an otherwise identical investment down to tiny amounts could produce
a very different annualized return; fully cancelling dated cash flows could also
receive an arbitrary rate.

The solver normalizes amounts, nets equal-date flows with compensated summation,
uses a rate-accuracy stopping criterion, and rejects data without meaningful dated
capital. Existing year-length and bounded root-selection semantics remain intact.
Tests include analytic returns across many scales, cancelling flows, randomized
cases and large repeated-date inputs. Multiple-root cash flows retain the existing
selection limitation; the solver does not make an economically ambiguous root unique.

### Account daily history: repeated number formatting

The daily account table reused two sets of Czech number-formatting options but
constructed the formatting machinery repeatedly for each visible amount. The large
synthetic profile's initial 91-row view makes 639 calls with those two option sets.
Two module-local `Intl.NumberFormat` instances now format those same values. No row,
financial calculation, date, rounding threshold, flow suppression or sign changes.
Regression tests compare exact previous Unicode strings at rounding boundaries,
negative zero, null values and large amounts. Separate production measurements
compare the unchanged audit candidate with this narrow variant; final run links and
results are recorded in the PR description. This is not an attribution of every
observed timing difference to number formatting.

### Browser persistence: saved scenarios and manual ETF composition

An unreadable or damaged browser store previously became an empty in-memory list.
An ordinary subsequent save/import could then erase the older contents.

Scenario storage now preserves unreadable data, blocks ordinary replacement, exposes
retry, and responds to native cross-tab storage events. It checks the stored revision
before writing. This is a best-effort stale-edit check, not an atomic transaction
between simultaneous tabs.

Manual ETF composition in IndexedDB follows the same preservation rule: only a
missing key means an empty collection. Invalid/unreadable content blocks manual
writes until a successful explicit reload. Automatic issuer rows remain separate.
Browser fixtures exercise damaged storage, preservation, reload and cross-tab updates.

The three X-Ray limit stores (security, sector and location limits) now use the
same preservation rule. Malformed, lossy or unreadable records block ordinary edits
and show a retry action. Writes also check the source revision so an edit cannot
silently replace changed data from another tab. Explicitly confirmed restoration
from a validated plan backup remains available and checks the captured source data.
Browser regressions include corruption between rendering an editor and submitting
a change; original stored bytes must survive.

Manual X-Ray CSV also rejects repeated recognized headers (including alternate
spellings) and impossible calendar dates such as 31 February. Deliberately missing
legacy dates remain unknown; they are not replaced with a fabricated date.
Source selection still permits a valid issuer snapshot to replace legacy manual
rows with an impossible calendar day, and conversely permits a valid manual source.
Only candidate arbitration defers that calendar check; the selected result and new
imports remain strictly validated.

The session-storage cooldown helper is also resilient to denied storage and invalid
future timestamps. Its `AutoSync` component currently has no app caller; this is a
latent helper correction, not evidence that the actual background sync previously
depended on that component.

### Cash-flow CSV: calendar meaning and account identity

Native JavaScript parsing tried month-first interpretation before the Czech parser,
so `1.2.2026` could become 2 January. Impossible dates could roll into another month.

The importer now has explicit day/month ordering, validates calendar days and times,
shows the interpreted example and warns before omitting invalid rows. Correctly
interpreted existing ISO timestamps and unambiguous legacy local-noon dates preserve
their import identity. Nonexistent local daylight-saving times are rejected.

A separate stable bank/account source scopes transaction identities; counterparty
labels and export filenames do not identify an account. Identical IDs from different
sources must not overwrite one another. Unscoped legacy matches require an explicit
same-account versus different-account decision when the old evidence is ambiguous.
Preflight and FX conversion finish before the import writes atomically.

Previously misinterpreted dates cannot be repaired automatically without the original
source and a reliable row identity. Reimporting corrected dates without external IDs
can create distinct rows; the UI explains that limitation.

### Windows startup: usable recorded builds during a fetch outage

The bootstrap's cached fallback previously reached a launcher that fetched again
unconditionally and stopped on failure.

Offline continuation now requires the existing clean-checkout gate, branch `buuk`,
an exact recorded build revision, a nonempty production build ID, an installed Next
entry point and matching dependency-lock evidence. It does not switch branches or
advance a cached remote ref. Missing or inconsistent evidence still stops startup.

The regression executes the actual update block against a disposable Git repository
under PowerShell 7 and Windows PowerShell 5.1. The desktop documentation also covers
refreshing an older installed bootstrap that cannot reach its own update step.
No conclusion about the user's current installed machine is inferred from old logs.

## Follow-up integrity repairs

### Trading 212: missing converted cash is not opening capital

A completed API traversal could still contain a deposit, dividend or fee whose
historical CZK conversion had not yet been obtained. Reconstruction omitted that
movement and absorbed its value into the opening cash residual, while reporting
complete cash history. In a cash-only SQLite reproduction, a later EUR 100 deposit
with a missing CZK conversion made an earlier CZK 500 balance appear as a fully
reconstructed CZK 3,000 balance.

The existing cash pass now counts unusable included amounts and keeps the
reconstruction partial until those values are known. It does not invent an FX
rate, rewrite the ledger, change current provider money or replace a provider
snapshot. A later successful conversion restores the complete reconstruction.
Explicit zero remains known; other-account and enrichment-only rows stay excluded.
The real SQLite regression also preserves the existing cursor and order-review
guards. The targeted before/after runs are recorded in the PR verification.

### Issuer diagnostics: independent observation without portfolio cache writes

The UI diagnostic called the normal issuer adapters with a forced refresh. That
could replace or renew the application cache; iShares could instead reject an
older valid response because the application already held a newer snapshot.

All diagnostic calls now use a separate cache policy: fetch and validate the
actual response without reading, replacing or renewing the portfolio's cached
composition. This applies to iShares, State Street, both Vanguard funds and the
Invesco archive. The diagnostic report still has its own five-minute cooldown
and concurrent-request sharing. Source URLs, parser rules and ordinary portfolio
refresh behavior are unchanged.

Actual adapter tests cover older/newer observations, retained rows and fetch time,
failures and the original twelve-hour expiry. The actual POST handler is executed
with isolated dependencies to check all fifteen targets, stale classification,
shared requests and diagnostic report reuse. This does not establish live issuer
availability from the user's network.

### Windows: incomplete dependencies with a matching lock hash

The online launcher could reuse a dependency directory whose recorded lock hash
matched even when the Next.js entry file was missing. It now also requires a
nonempty entry file, repairs an incomplete installation with the existing locked
npm install, and verifies the entry before recording success. Matching valid
dependencies are still reused.

The offline build guard is unchanged. The existing verified-process shutdown
still precedes installation to avoid Windows file locks. A disposable real
PowerShell test invokes the actual installation block and npm process helper,
including missing/empty/directory entries, lock mismatch, failure and a zero exit
without a usable entry. Both PowerShell runtimes run it in the main Windows CI.

### Plans: revalidate a copy retained by an open settings page

A full JSON restore changes the database plan copy, while a router refresh can
retain the client component's previously loaded copy. Restoring that client copy
without checking its revision could overwrite current local plans with an older
snapshot.

The restore flow re-reads and validates the current database copy before the
replacement confirmation. A changed revision updates the preview and requires a
new confirmation without local writes; a failed check leaves local plans intact.
All local groups are checked again after the asynchronous read so edits made
during the check are not silently replaced.
A pending restore is cancelled when the component unmounts, and the current
autosave state is checked before confirmation and writes. This prevents a late
callback from restoring an older copy into a newly enabled autosave session. Browser coverage exercises the real
full-restore workflow with the planning component still mounted, stale-revision
retry, failed/malformed responses and edits during the pending request.

Local browser storage has no atomic transaction across all plan groups. This
repair protects the verified pre-write boundary; an actual storage write failure
can still require reviewing the reported partial restoration.

### Trading 212: current performance requires demonstrated account history

A current account value and one recorded deposit were enough to produce a numeric
profit even when provider cash history was explicitly incomplete. The real SQLite
regression demonstrated CZK 2,000 current value and only CZK 1,000 known deposits
being reported as CZK 1,000 profit and approximately 100% XIRR.

Performance now requires the existing completion evidence for the same Trading 212
account: the actual account binding, all three API traversals with no pending
historical or recent cursor, and the audited version-3 export backfill through its
configured floor. An old reconstruction flag cannot override a current pending
cursor, and another account cannot borrow the active account's global checkpoint.
An explicit incomplete reconstruction remains incomplete.

Known current values, recorded deposits, transactions and provider snapshots are
preserved. Account, portfolio, historical chart and daily return calculations keep
profit and return unavailable until the history is evidenced. Legacy rows without
completion metadata stay usable as partial history; the application does not
invent opening capital or certify an independent CSV import which it does not
actually implement.

The actual production-functions/SQLite reproduction failed in three new assertions
before the repair ([run 48851774820](https://github.com/Jasmetk0/FinanceOS/actions/runs/48851774820))
and passed all 15 targeted tests afterwards
([run 48852779543](https://github.com/Jasmetk0/FinanceOS/actions/runs/48852779543)).
Completing the checkpoint and adding the missing CZK 1,000 deposit restores zero
profit. Additional cases cover all six pending cursors, invalid blank cursors,
stale and missing metadata, wrong account binding, other providers and unchanged
source rows. Current-head browser and complete-suite evidence is recorded in the
PR description, separately from these before/after reproductions.

The production browser scenario verifies incomplete, complete, pending-again and
complete-again states. The latter two transitions change only provider checkpoint
metadata, exercising the warm chart cache as well as account/daily performance.
Known values and source rows must survive all read-only visits.

### Windows: complete installed desktop lifecycle on a disposable runner

The actual installer and installed Start/Stop shortcuts have a complete hosted
Windows rehearsal using production scripts, real locked npm installation,
production builds, background backup and HTTP application checks. The verified
upgrade is exactly e3e54a4c3f367812a5773d55c2816396b745e32f to
944a9640064e2cdcc3af79510f38a58b4d04411f:
[successful run 48856212640](https://github.com/Jasmetk0/FinanceOS/actions/runs/48856212640).

All twelve exported collections match across the prepared baseline, update,
daily backup and isolated checkpoint recovery. The expected two manual-ledger
backfills occurred before establishing that comparison baseline. Build IDs are
reused on ordinary relaunch and change on upgrade; the actual loopback listener,
owned server and background-worker processes are checked across stop and restart.

The initial attempt failed before npm because a PowerShell 7 test driver passed
an incompatible module search path into Windows PowerShell 5.1. The corrected
driver verifies the actual desktop runtime before launching the application.
No production script was changed to accommodate that harness error.

[The complete rehearsal record](FINANCEOS_DESKTOP_LIFECYCLE_20261211.md) pins
the production and diagnostic sources and describes the evidence and limits.
The Git origin is a disposable local mirror; no private broker connections,
credential migration, default-browser association, user computer or cross-version
downgrade is claimed. Later financial/issuer revisions require their own standard
current-head checks; this installed-lifecycle result remains scoped to its
recorded production revisions.

### Performance comparison: separate synthetic load from provider coverage

The generic multi-account benchmark now declares generic-brokerage-v2 and
report schema 10. Its four/eight synthetic brokerage accounts use the manual
provider and complete generated ledgers; no shared Trading 212 checkpoint is
invented for them. The generator preserves amounts, transaction timing, position
and price counts, and the 2,000/50,000-transaction workloads. The large fixture
explicitly verifies all eight numerical account XIRRs and the portfolio XIRR.

Both sides of the production comparison use this same current generator.
The comparator rejects differences in fixture version, methodology or provider
counts. Results must not be presented as comparable with the old multi-Trading-212
schema-9 profile. Actual Trading 212 history behavior has a separate production
browser scenario. The mixed-provider fixture certifies only its bound Invest
account; its retained CFD account and combined return remain explicitly incomplete.

### Public ETF X-Ray: verified official workbook fallback

The public canary on 944a9640 again received HTTP 400 from all ten configured
iShares CSV URLs. The official product pages separately advertised full BlackRock
SpreadsheetML workbooks. Each of those ten URLs was followed and its complete
public response retained with an exact content hash. Later schema, financial and
classification analysis reused those same bytes without further issuer requests.

The adapter accepts only individually verified workbook contracts after the
same fund's primary CSV returns HTTP 400. Fund ISIN, product, complete name,
benchmark, income policy, currencies and the exact nine/ten-column schema are
bound to an explicit full URL. Redirects, partial responses, malformed successful
CSV and an unrecognized fund do not authorize a different endpoint. The existing
decoded 8 MiB limit, timeouts and credential-free request policy remain.

The reader checks the complete bounded SpreadsheetML document, full Holdings
marker, independent Equity row count and matching dates. It rejects unsafe XML
constructs and ambiguous metadata. Source tickers with multiple rows receive
separate collision-checked worksheet-row identities, even when names and currencies
are identical. Unknown ISIN, SEDOL, exchange and issuer location stay unknown;
these row identifiers are limited to their fund and snapshot.

An actual Type column is preserved. Explicit derivative, unknown or blank supplied
types cannot be promoted to stock from Asset Class alone, while the source without
Type retains its original classification contract. Duplicate normalized CSV
headers are rejected. The observed INRG and IUS3 workbook disclaimers disclose
CFDs without identifying the affected Equity lines, so those workbooks remain
unapproved. SEMI also exceeds the existing negative-exposure model limit; IUS3
has both restrictions.

Both successful fetches and cache hits retain the actual workbook URL.
The API diagnostics, standalone inspector and global public canary accept only
that fund's exact source alternatives and report the source that supplied the
data. Diagnostic reads remain separate from production cache state; a rejected
or older response cannot replace or renew a validated snapshot.

### X-Ray: validate rounded weights against independent fund assets

The retained EIMI workbook exposed a false rejection in the existing weight check.
All 2,814 source Equity rows matched the independent published count, but the sum
of rounded published weights was 98.35%. Multiplying each market-value ratio by
that rounded aggregate predicted 12.627071% for TSM, against published 12.84%.
The same-date Net Assets of Fund gives 12.844138%, within the original tolerance.
The original mismatch and all source hashes are preserved in
[the before-fix replay](https://github.com/Jasmetk0/FinanceOS/actions/runs/48863818516).

The workbook contract now requires exactly one positive finite
`Key Facts / Net Assets of Fund` in its configured base currency and with the
same holdings date. Share-class assets and the NAV per share cannot substitute
for that field. The signed Market Value sum must additionally agree with it
within 0.1%; nonfinite totals and arithmetic are rejected. The independent
reference supplies the denominator for each published-weight comparison using
the original tolerance. The CSV path without this verified workbook evidence
keeps its original aggregate-weight denominator. The separately described Type,
duplicate-header and finite-number checks apply to both formats.

The published-weight 98–102% range, negative/positive value bound, date and row-count
checks remain. Output coverage retains the published shortfall: EIMI is 98.35%
with 1.65% uncovered, and ACWI is 99.85% with 0.15% uncovered. The change does not
normalize those values to 100% or treat notional derivative value as a stock.

A deterministic producer regression uses NAV 10,000, ten positions worth 865.30
with published weight 8.65%, and 300 positions worth 4.49 with published weight
0.04%. Those correctly rounded weights sum to 98.50% despite the complete
10,000 value. The corrected independent-reference validation accepts the data,
while retaining 98.50% output coverage. Missing, duplicated, wrong-date,
wrong-currency, invalid and inconsistent reference values remain rejected.

[The complete workbook report](XRAY_ISHARES_OFFICIAL_WORKBOOK.md) records the
individual contracts, retained-body replay, numerical evidence and remaining
limits. Final source-pinned public availability is reported separately in PR #327;
a synthetic test or a retained response is not a fresh network observation.

### X-Ray: retain the source of the data actually displayed

A failed issuer refresh retained the last valid composition but replaced its
fund metadata with the failed attempt, losing the old source URL. A rollback
response could likewise describe a different source from the rows still displayed.

The saved snapshot now records the provenance of its used rows separately from
the last response's status, date, error and URL. A retained group can inherit that
provenance only from a validated previous cache, the same fund and role, and the
same full set of rows. A failed incoming URL cannot become the source of old data.
Old records without sufficient evidence remain without a source link.

The existing component already publishes the built snapshot's fund metadata.
Its displayed link and official/archive/proxy label now use the retained-row
provenance, while the latest attempt remains visibly failed or regressed.
The original per-fund expiry is preserved, and expired rows lose their source
metadata as well. Synthetic regressions cover the production workbook adapter,
reconciliation, cache construction, serialization and reload, source separation,
legacy records and expiry. The existing production browser scenario additionally
checks the actual rendered source link across failure and reload.

## Reproducible verification and evidence

The authoritative result is the completed workflow set for the **same current PR
head and base**, not a mixture of successes from earlier revisions. See
[PR checks](https://github.com/Jasmetk0/FinanceOS/pull/327/checks) and the evidence
section in its description. Revisions and source hashes are included in artifacts.

| Gate | Relevant evidence |
| --- | --- |
| Complete source audit | Whole-tree `inventory.json`; JS/TS syntax/imports; JSON/YAML parsing; locked dependency audit; all Python syntax, regressions and isolated CPU smoke. |
| Windows CI | ESLint; all Node tests; production build/type checks; Stable and isolated Preview smoke; SQLite; launcher/backup checks in both PowerShell runtimes. |
| Trading 212 cash regression | Focused accounting/pagination tests and real production server synthetic import/reconciliation. |
| Production benchmark | Same-runner baseline/candidate measurements; synthetic accounting and provider imports; backup/restore; browser behavior; local model boundary probes. |
| Retirement risk benchmark | Existing deterministic numerical comparison and workload measurements. |
| Dependency security gate | Locked installed dependency evidence; a successful run is not a proof against unknown vulnerabilities. |
| Annual report export | Existing accounting/export regressions and actual production export/financial-row preservation. |
| Existing AI boundaries | Existing evaluation/runtime safeguards, scoped browser consent and Python regression; no new training or real-data activation. |

The initial implementation runs exposed stale source-location assertions and a
SQLite row-prototype mismatch in new tests. The production analytics test harness
also exposed Windows CRLF import stripping; it now extracts production functions
through the TypeScript AST and explicitly exercises CRLF source. Those tests were corrected to assert
the extracted behavior and compare row values. Financial behavior checks were
retained; failed runs are not counted as successful release evidence.

Local reproduction uses Node 24 and the repository lock file:

```bash
npm ci
npm run audit:source
npm run lint
npm test
npm run build
```

The Python and Windows commands, environment isolation and fixture setup are defined
in the checked-in workflows. No private accounts, credentials or user financial
records are required by the CI fixtures.

## Practical limits and next acceptance

- Automated production/browser checks use synthetic accounts. They do not prove
  reconciliation of the user's complete Trading 212, Kraken, Mintos or Investown history.
- The user's Windows computer and its installed bootstrap were not attached to
  this audit. Actual desktop update/relaunch on that installation remains a local
  acceptance step after reviewing the candidate.
- Historical repairs alter only data for which the retained source establishes
  the correction. Missing provider history, unsupported token prices and uncertain
  legacy identities stay explicit.
- GPU fine-tuning, every historical experimental workflow and live broker connectivity
  are not established by the source parser or CPU smoke. Public issuer network
  observations are pinned separately; they do not establish availability from
  the user's local network or support for every fund.
- No automatic merge, release tag, deployment, AI model activation or real-profile
  migration is part of this source-audit pull request.

The existing [release checklist](FINANCEOS_2_RELEASE_CHECKLIST.md) remains the place
for full product-release acceptance. This report describes the audit and concrete
repairs, rather than certifying an untested personal installation.
