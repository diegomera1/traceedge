# Contributing to TraceEdge

Start with the English or Spanish README and the architecture decision records. Open a focused branch. Describe the failing case first, then implement the smallest change that fixes it. Include a negative test and a short note on the tradeoff. Keep user-facing changes keyboard accessible, verify a narrow viewport, and use fictional fixtures.

## Local gates

Use Node 24.22.3 and the Rust toolchain specified in rust-toolchain.toml. Run `npm run setup`, `npm run lint`, `npm test`, `npm run e2e` and `npm run bench -- --quick`. For a timing change, run the full experiment, keep the raw measurements and explain the scope and units of each comparison. Check that both implementations return matching verdict bytes before timing them.

Keep lockfiles in sync. Use a separate database or local state for tests. Never run cleanup scripts against shared resources. Document any AI assistance, the code you inspected yourself, the checks you ran, and what remains unverified. Commit messages should describe an actual change. Do not publish packages, data or deployments from CI.
