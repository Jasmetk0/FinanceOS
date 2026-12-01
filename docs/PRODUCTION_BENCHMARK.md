# Production performance benchmark

Run Node 24, npm ci, npm run build, then:
```sh
node scripts/benchmark-production.mjs --report benchmark-report.json
node scripts/benchmark-production.mjs --profile large --samples 15 --report large.json
```

The runner starts the actual production server on a temporary loopback port with a fresh, unique FINANCEOS_DATA_DIR. It initializes the schema, stops the server, seeds synthetic SQLite data, restarts the server and measures five real page routes. No brokerage credentials or real user database are used. External price fetches are disabled; no sync is invoked. It deletes only the temporary directory it created, after the process stops. Report files are explicitly requested and never overwritten.

| Profile | Accounts | Assets/holdings | Transactions | Snapshot rows |
|---|---:|---:|---:|---:|
| Small | 4 | 80 | 2,000 | 2,920 |
| Large | 8 | 400 | 50,000 | 14,600 |

Metrics: health readiness time, fixture insertion time, first visit per route in the same populated process, warm HTTP time to headers and full decoded body, decoded response bytes, raw sample arrays, median and nearest-rank p95. Linux RSS is the observed Next CLI process at the end of each request, not peak memory or entire process-tree memory. Seven samples by default; p95 is therefore effectively the maximum. Server startup does not include build. No client hydration, visual paint, internal SQL timings or external API latency measurement yet.

The workflow runs on Ubuntu with Node 24 and uploads JSON reports. Compare identical profiles, Node version, OS, sample count and hardware; hosted runner variance is expected. No hard timing gates yet. A report produced from a PR measures that branch, not necessarily the main branch. For baseline comparison run the same script against a build of the baseline in a separate worktree. Current fixture is illustrative rather than a reconciled financial portfolio: amounts and ledger history are for performance load, not accounting validation.

## Fresh valuation and Chromium extension

Pass `--as-of YYYY-MM-DD` with today's UTC date to use fresh valuations and balanced synthetic deposit/withdrawal distributions across every account. This is a separate workload from the original stale fixture; never compare their absolute latencies as an optimization result. Both A/B builds use the same explicit date. The browser test requires `--browser-dir` pointing to an isolated Playwright installation with Chromium installed. It checks numeric XIRR, client metric switching, keyboard and pointer tooltips on /performance, blocks non-loopback browser requests and records navigation/automation-action timings. It is not a frame-rate benchmark, and browser action timing includes automation overhead. The browser runs after HTTP samples. Prior run 46447095533 applies to the original stale fixture only.

Browser workflow pins Ubuntu 24.04 because the ubuntu-latest image moved to 26.04, which Playwright 1.58.2 rejects before launching Chromium (run 46449903623). The fresh A/B comparison now also checks equality of the displayed, rounded Czech XIRR percentage. Exact solver parity remains covered by the independent regression suite.

## Fixed synthetic valuation calendar (schema v3)

Fresh runs preload a benchmark-only calendar shim in the isolated Next server process (both builds use the candidate harness). Zero-argument Date construction and Date() return the same noon UTC instant for the selected fixture date, so the existing XIRR terminal valuation date is identical across A/B builds. Explicit Date arguments, Date.parse/UTC, Date.now(), monotonic clocks and timers are unchanged. This intentionally separates synthetic financial calendar reads from runtime timing; do not use the shim in production. Stale runs do not preload it. Compare only reports with matching schema, fixture and calendar. Browser clock is not frozen; no claim of general time-dependent UI parity. Strict displayed XIRR equality remains required. Run 46514218930 previously failed on 631.51 vs 631.50; subsequent 46514739175 passed but does not prove that clock variance was eliminated. New CI required.

## Account detail benchmark (schema v4)

Both synthetic profiles now also request `/accounts/bench-account-0`, checking the seeded account name in the response. This measures the production account detail end-to-end, including all its existing work, not only the scoped XIRR path. The same candidate harness runs against both builds. Earlier reports contain five routes; do not compare schema v3 with v4 as identical workloads.

## Priced history workload (schema v5)

Both builds receive 90 deterministic daily CZK closes for one quarter of synthetic instruments (1,800 small / 9,000 large price rows). Counts are verified and compared. The history page now exercises actual historical position reconstruction, not just its empty-price branch. This changes the workload; do not compare absolute timings with schema v4. Reconstruction input queries are batched and cached by database revision; financial calculation order over assets and days remains unchanged. This workload is not a reconciled investment portfolio.

## Full history report cache and rendered parity (schema v6)

The full historical report now has its own revision-aware cache. On a miss, its ledger, summary, coverage and interactive chart are built inside the same read snapshot; the lightweight chart cache remains separate. This can retain a second copy of the chart per connection in memory. All report components are recorded data or UTC-day dependent; runtime-sensitive XIRR is not cached. Chromium now checks the nonempty reconstructed SVG line, tick labels and all price-coverage table rows in both builds using a SHA-256 digest. This is rendered parity, not exact raw numeric proof. The comparison also prints first-visit timings from the existing samples (shared process, not isolated cold starts). The synthetic data distribution is unchanged from schema v5.

## Process memory telemetry (schema v7)

Each populated server now records Linux /proc/PID/status VmRSS and VmHWM at readiness, after each first visit, after every warm request, after the HTTP phase, and after the browser phase. All raw observations and median/p95/max sampled RSS are retained. VmHWM is the kernel-reported process-lifetime resident high-water mark, not a per-route peak; the browser-phase mark includes the HTTP phase. This excludes child processes and the separate Chromium process, and is not V8 heap usage or exact cache size. Missing observations are null and counts are explicit; incomplete samples do not produce percentage comparisons. Memory observations occur outside the timed request. No forced GC, no hard memory gate, and no new application endpoint. Earlier schema v5/v6 rssBytesAfterRoute records only the last observed RSS; it is retained for compatibility but is not a peak. Workload unchanged from v6.


## AI analyst and default export (schema v8)

Both builds now measure eight routes, including `/analyst` and `/api/export/ai-context` on the same small and large synthetic databases. Export validation runs after the timed full-body read; raw samples retain only counts and schema, never the financial payload. The comparison records the export schema and optional-section counts. A v1 baseline and v2 candidate intentionally differ in privacy scope; response size and latency changes therefore combine scope changes and optimization, and do not isolate the effect of request-local reuse. To isolate V35/V36, compare builds of those exact revisions with the same v8 harness and identical fixture and hardware. No hard performance gate or external AI call. Earlier schema v7 reports are not directly comparable as the route order and workload have changed.
