# Security policy for TraceEdge

This repository is intended for source review and isolated demonstrations. Run it on loopback. Never expose the demo server or its sample accounts to the internet. Use only local, synthetic fixtures. Do not paste credentials or real records into issues, logs, screenshots or pull requests. Keep local settings and generated data out of Git.

## Trust boundary

Loopback only. The two local operator identities and the role selector are fixtures. The CLI channel keys and signed cookie key are random and distinct. The session selector does not authenticate real people. Keep .dev.vars private. The service accepts only bounded binary measurement frames. The benchmark uses a fresh loopback Worker on 6617. Never point this harness at a shared service. Only the latest 64 packet bodies are retained per stream. Stored sensor readings are kept in the private local database.

## Reporting

Report concerns privately to the repository owner through an established private channel. If GitHub private vulnerability reporting is available, use it. Include the affected commit, expected and observed behavior, and a minimal synthetic regression case. Do not test anyone else’s service. If credentials are ever disclosed, notify their owner privately and arrange revocation before any cleanup.

Only the current development branch is maintained. Review security advisories and rerun negative cases before any release.
