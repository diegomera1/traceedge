# ADR 001 · A synchronous identity boundary per plant

**Accepted for this local implementation.**

## Context

A valid temperature can be outside the configured interval. Validity, alert state and duplicate identity are different concerns. The gateway cannot delegate duplicate handling to a browser or to two independent validation implementations. A network retry must not overwrite an earlier measurement.

## Choice

Use a Hono Worker and one SQLite-backed Durable Object per authenticated plant. The object serializes a token bucket, durable readings, counters and receipts using a synchronous storage transaction. The object initializes a versioned schema at startup and refuses unknown future versions. Rows use a unique sensor and sequence within the bound stream. The object retains original bytes for comparison and stores accepted observations independently of receipt retention.

The binary schema is intentionally small. It preserves unsigned timestamps and signed values without decimal conversion. A self-describing JSON schema would be more flexible when adding fields. Here the version byte makes incompatible updates explicit. The frontend encoder checks integer widths to prevent silent truncation.

The Worker imports a [precompiled Wasm module](https://developers.cloudflare.com/workers/wrangler/bundling/). The Rust toolchain [targets WebAssembly](https://doc.rust-lang.org/rustc/platform-support/wasm32-unknown-unknown.html) without file or network APIs. Validation copies a bounded input buffer and returns an owned verdict array. There are no awaited operations or host callbacks during these copies. The TypeScript implementation uses a DataView and the same external protocol. Shared execution and persistence isolate the cost of the validators. The Node harness explicitly includes byte copies in the timed path.

## Storage experiment

An early implementation made one SQL insertion for each valid row. The current implementation sends all candidates through SQLite’s JSON table function, extracts the original bytes from a bound binary parameter and applies a deterministic input order. It maps returned IDs by identity instead of depending on unspecified RETURNING order. When a batch contains repeats or preexisting keys, one additional query compares their original bytes. An invariant checks the partition of outcomes before commit.

[Durable Object storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) supplies one transactional boundary. A separate KV cache would introduce consistency and invalidation concerns for the hottest path. A separate D1 index or R2 archive would add coordination overhead without a current cross-stream reporting or large-object requirement. They can be reconsidered if retention or reporting changes.

## Limits

One hot plant can saturate one object. Sharding by sensor would affect stream-level order, rate limits and aggregates. The current design favors inspectable consistency. The equality rule prevents overwrites but does not handle sensor sequence resets. A production protocol needs an explicit device epoch and a decision about replay retention. A real multi-user platform would replace the demonstration selector with actual identities and scoped grants.

The local benchmark does not justify an unconditional language preference. Retain the simpler TypeScript reference as an independent check. Use the Rust module when its portability or measured CPU cost matters. The deployed Worker timing and operating costs remain unmeasured.
