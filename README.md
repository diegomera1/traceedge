# TraceEdge

**In development · Local measurements · Synthetic plant telemetry**

[Watch the local demo · 50 s](docs/demo.mp4) · [English captions](docs/demo.en.vtt) · [Subtítulos en español](docs/demo.es.vtt)

[Español](README.es.md) · [Reproducible benchmark](docs/evidence.md) · [Binary protocol](docs/protocol.md) · [OpenAPI](contract/openapi.json) · [Study guide](docs/study.md)

A packing line sends temperature, humidity and motor readings in bursts. Gateways can retry, send damaged data or reuse an event ID with a different value. TraceEdge classifies every record, retains valid observations exactly once per stream identity, and distinguishes an operating excursion from a malformed measurement.

![Two local plants, a request budget, and real rows from the synthetic packet generator](docs/images/stream.png)

## Reproduce locally

Use a POSIX environment with Node 24.22.3, npm 11, Rust via rustup, Git and a Chromium-compatible browser. The pinned toolchain uses Rust 1.100.1 and `wasm32-unknown-unknown`. The module has no host imports or third-party Rust crates. There are no hosted service prerequisites.

```sh
rustup toolchain install 1.100.1 --profile minimal --component rustfmt --component clippy --target wasm32-unknown-unknown
npm ci --ignore-scripts
npm run setup
npm run build
npm run dev
```

Open [the local console](http://127.0.0.1:6217/). Setup creates three private, random local keys in `.dev.vars` and compiles the module. Each stream creates its SQLite schema at first access. The local Durable Objects persist in `.local/state`. Stop with Control+C.

### Demo

1. On a fresh North plant, select **Send batch**. Use seed `8294`, 32 mixed records and **Rust / WASM**. A **Dry run** finds ten malformed rows. Filter the outcomes to inspect the rejected records and their reasons.
2. Submit the same bytes. The new receipt contains 22 accepted records and ten rejections. Download it, switch the replay engine to TypeScript and replay. The second receipt records 22 duplicates and zero additional stored records.
3. Send a single reading for an unused sensor with the same sequence twice and a changed value on the second call. Inspect the conflict. The original remains available. Switch to **Auditor** to test the read-only UI.
4. Switch plants and verify that the other plant has a separate history and request budget. Open **Benchmark** for the actual captured experiment. The two timing series and percentiles are selectable.

From a second terminal, use the fixed local client to generate 48 rows per call.

```sh
npm run sample -- 43 wasm
npm run sample -- 43 typescript
```

## What the measurements support

The Rust/Wasm module processed mixed, 128-row packets in **6.77 ns per row** at the median versus **22.88 ns** for TypeScript in a repeated in-memory Node test. Over HTTP and durable batched storage, 64-row requests measured **7.049 ms** for Wasm and **7.113 ms** for TypeScript. Wasm finished first in 145 of 288 pairs. This sample provides little basis for choosing a language for the whole service on latency alone.

The larger observed change followed grouped writes. Median request duration fell from approximately 8.9 ms to 7.1 ms in both cases. Storage versions were measured sequentially. See [timing definitions and limitations](docs/evidence.md) and the [interactive view screenshot](docs/images/benchmark.png).

## Engineering walkthrough

![Do both validators agree?](docs/decision.en.svg)

Compare the outputs before the timings. The same binary events go through both validators, and the HTTP trial includes shared storage overhead. The observed median and tail latency answer different questions.

[Reproduce the checks](docs/evidence.md) · [Study guide](docs/study.md) · [AI assistance](docs/AI-ASSISTANCE.md)

## Architecture

```mermaid
flowchart LR
  UI[React operator console] --> Gateway[Hono Worker]
  Sender[Local binary client] --> Gateway
  Gateway --> Auth[Channel key or signed session]
  Auth --> Stream[One Durable Object per plant]
  Stream --> Rate[Persistent token bucket]
  Rate --> TS[TypeScript DataView]
  Rate --> Wasm[Rust validator in WebAssembly]
  TS --> Decide[Per-row outcome]
  Wasm --> Decide
  Decide -->|commit| DB[(SQLite observations and receipts)]
  Decide -->|dry run| Gateway
  DB --> Gateway
  Bench[Node timing harness] --> TS
  Bench --> Wasm
  Bench --> Gateway
```

A fixed-size batch reduces framing overhead. The Worker bounds the body, requires authentication and routes to the plant selected by the credential. A synchronous SQLite transaction in the Durable Object manages the budget, identity, byte comparison, counters and receipt. Content never crosses to a remote service. [Decisions and alternatives](docs/adr/001-storage.md).

## Quality gates

```sh
npx playwright install chromium
npm run lint
npm test
npm run e2e
npm run bench -- --quick
npm run bench
npm audit
```

The browser suite uses port 6417. The timing harness uses port 6617 and its own temporary local state. Results go to a new folder under `.local`. The dashboard always identifies recorded results. CI checks build, formatting, types, Rust, module parity, Worker behavior and a short benchmark smoke test. It does not deploy.

## Boundaries

This is a local laboratory with two example channels. The role picker is deliberately accessible to the person operating the demo. It is unsuitable for public access. Each stream retains all observations and only the most recent 64 packet receipts. Real deployment needs retention, identity, shard design, tested capacity, operational monitoring and a resource budget. Local testing incurred USD 0 of cloud charges. See the [Workers](https://developers.cloudflare.com/workers/platform/pricing/) and [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) pricing pages before modeling a hosted load.

Original code uses [MIT](LICENSE) to support reproducible inspection. Dependencies, tools, icons and fonts retain their own licenses. See [AI assistance](docs/AI-ASSISTANCE.md), [security](SECURITY.md) and [contributing](CONTRIBUTING.md).
