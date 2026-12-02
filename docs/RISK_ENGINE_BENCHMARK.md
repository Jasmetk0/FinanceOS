# Retirement risk engine benchmark

Run on Node 24, without account data or network requests:

```sh
node --expose-gc scripts/benchmark-risk-engine.mjs --report risk-candidate.json
node scripts/benchmark-risk-engine.mjs --compare risk-baseline.json risk-candidate.json
```

The two fixed synthetic workloads use 2,000 paths × 60 years and 10,000 paths × 100 years. All nine modes run sequentially, with one warm-up and three timed samples by default (2–7 via --samples). The baseline is the integration commit immediately before worker transport, not buuk: buuk does not yet expose all nine modes. GitHub Actions compares both engines on the same runner. The fixed baseline is intentionally separate from the production HTTP A/B benchmark.

Each run records wall time, process CPU time, RSS and heap differences, and SHA-256 of the full JSON result. Comparison fails on unequal fixtures, environment or output digests. Hashing and optional explicit GC are outside timed calls. RSS and heap deltas are not peak allocation measurements. No latency thresholds are imposed on shared runners. Intentional numerical or model changes require review of parity and a separately justified baseline update; do not silently reset it.

This benchmark measures the calculation core, not the Web Worker launch/structured-clone overhead, frame rate or UI responsiveness. Those require browser-side measurement. Synthetic historical samples are not actual returns or predictions. Results should not be compared across unrelated hardware.

