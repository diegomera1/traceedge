# Measurement and verification record

## Reproduce both storage implementations

The main checkout uses grouped SQLite writes. `npm run bench` compiles the module and starts six independent Node processes serially. Each uses a fresh local Wrangler state on port 6617. A shorter `npm run bench -- --quick` checks the harness only. Neither mode changes the checked-in numbers.

The initial storage implementation is captured in [a source patch](../bench/row-writes.patch). To reproduce it, use **a separate disposable extraction of the source archive**, run the setup commands in the README, check the patch with `git apply --check bench/row-writes.patch`, then use `git apply bench/row-writes.patch` followed by `npm run bench` in that disposable copy. The patch restores the earlier one-insert-per-row method. Both paths were checked in a clean extraction.

- [Initial summary](../results/row-writes/summary.json) and [first raw trial](../results/row-writes/trial-0.json)
- [Grouped summary](../results/batch-writes/summary.json) and [first raw trial](../results/batch-writes/trial-0.json)
- All six raw trial files in each results directory contain the individual paired timings, ordering, seeds, input and output hashes. [The aggregate test](../tests/bench.test.ts) recomputes the summaries and regenerates the input corpus. [Harness](../bench/trial.ts) · [Statistics](../bench/stats.ts)

## Host and method

Apple M1 Max arm64 with ten logical CPUs. Node 24.22.3, V8 13.6.233.17-node.63, Rust 1.100.1, Wrangler 4.177.0. Compilation targeted `wasm32-unknown-unknown` with optimization level 3, link-time optimization and overflow checks. The module measured 18,213 bytes. Reports include the binary digest. Timings use `process.hrtime.bigint()` from Node outside the local Worker. This also avoids relying on the behavior of [deployed Worker clocks](https://developers.cloudflare.com/workers/runtime-apis/performance/).

Each trial uses its own seed. The clean and mixed distributions share the underlying generated readings. Roughly one quarter of mixed records have one injected structural error. Before timing, the script asserts complete binary verdict parity. During timing it checks a sampled output checksum. The validation order follows a balanced ABBA sequence with trial offsets. The packet-size sequence rotates. No trial is dropped as an outlier.

### Kernel

For each shape and distribution, prepare 8,192 rows. One measured pass processes the same rows 16 times, for 131,072 validations. Each trial warms up with six pairs and records 24 pairs, for 144 samples per engine and case. The timings include reading input and returning an owned array of verdicts. The Wasm call includes both memory copies. They exclude corpus generation, module compilation, networking and storage. A per-row cost is a normalized batch duration. It is not a single-message network latency.

The later run returned these nearest-rank percentiles, in nanoseconds per row.

| Input | Rows per call | TS p50 | Wasm p50 | TS p95 | Wasm p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Valid | 1 | 92.97 | 61.07 | 95.65 | 63.01 |
| Valid | 16 | 26.05 | 8.77 | 27.40 | 9.63 |
| Valid | 128 | 22.98 | 6.44 | 24.46 | 7.32 |
| Valid | 512 | 21.67 | 5.55 | 22.95 | 6.21 |
| Mixed | 1 | 93.66 | 62.14 | 96.58 | 64.53 |
| Mixed | 16 | 26.09 | 9.30 | 27.64 | 10.39 |
| Mixed | 128 | 22.88 | 6.77 | 24.23 | 7.87 |
| Mixed | 512 | 21.42 | 5.83 | 22.64 | 6.79 |

### Full loopback requests

Each pair submits identical 64-row mixed packets to two separate, fresh plant streams on the same Worker. Which plant receives Wasm alternates across trials. Every trial uses eight warm-up pairs and 48 measured pairs. Each storage implementation produced 288 measured pairs. One engine was first exactly 144 times. The timer starts before fetch and ends when all response bytes arrive. Parsing the response and comparing outcomes take place afterward.

Both engines accepted 13,818 rows and rejected 4,614 across the measured requests for each storage version. No duplicates or conflicts were allowed in those throughput runs. This is a sequential, closed-loop workload.

| Storage | Engine | p50 ms | p95 ms |
| --- | --- | ---: | ---: |
| Per row | TypeScript | 8.904 | 10.866 |
| Per row | Rust/Wasm | 8.867 | 10.455 |
| Grouped | TypeScript | 7.113 | 8.533 |
| Grouped | Rust/Wasm | 7.049 | 8.901 |

Wasm finished first in 145 of the 288 grouped pairs. The median paired ratio of TS duration to Wasm duration was 1.002. The two near-equal HTTP medians and reversed p95 ranking call for caution. The kernel advantage did not translate into a clear complete-request advantage. The first and second storage experiments ran sequentially. Their differences can include host load, cache, temperature and scheduling. These results do not establish causation, cloud capacity, concurrent throughput, a production SLO or inter-region latency.

## Other checks

The final checkout and a clean extraction both passed four native Rust tests, thirteen Vitest checks and eleven Playwright cases. The tests include all 14 verdict bytes, 32,768 deterministic mixed records regrouped four ways, 8,192 perturbed rows, invalid memory lengths, altered duplicates, authorization, channel separation, rate recovery and a serial reference over another 1,152 records. A signed browser session exported an exact matching binary packet and a second engine replayed it. The selected accessibility checks include keyboard scrolling in the outcomes table, mobile layout and role changes. The OpenAPI test checks ten HTTP operations.

Formatting, strict types, Clippy for both targets and the Vite build passed. At the time of review npm audit and OSV returned no known findings for the 228 npm package/version coordinates queried. No external Rust crates are linked. Remote CI and hosted service behavior have not been tested.
