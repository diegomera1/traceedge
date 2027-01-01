# TE/1 wire format

The media type is `application/octet-stream`. Concatenate 1–128 records. No separator, JSON wrapper, compression or padding is accepted. Each record is 32 bytes in little-endian order. The in-memory library accepts up to 512 rows. Body size is validated before decoding.

| Offset | Bytes | Type | Field | Constraint |
| ---: | ---: | --- | --- | --- |
| 0 | 2 | ASCII | Magic | TE |
| 2 | 1 | u8 | Version | 1 |
| 3 | 1 | u8 | Metric | 1 temperature, 2 relative humidity, 3 motor speed |
| 4 | 4 | u32 | Sensor ID | 1–999999 |
| 8 | 4 | u32 | Sequence | 1–4294967295 |
| 12 | 4 | u32 | UTC time | Unix seconds in [1577836800, 4102444800) |
| 16 | 4 | i32 | Value | Physical domain below |
| 20 | 4 | i32 | Lower operating limit | Inside domain, strictly less than upper |
| 24 | 4 | i32 | Upper operating limit | Inside domain |
| 28 | 2 | u16 | Battery | 1800–5200 mV |
| 30 | 1 | u8 | Synthetic quality | 0–100 |
| 31 | 1 | u8 | Reserved | Zero |

| Metric | Wire unit | Inclusive domain |
| --- | --- | --- |
| Temperature | Thousandths of a degree Celsius | −80,000 to 150,000 |
| Relative humidity | Hundredths of a percentage point | 0 to 10,000 |
| Speed | rpm | 0 to 120,000 |

Only the first failing check is reported. Codes 1–11 represent magic, version, metric, sensor, sequence, timestamp, physical reading, invalid limits, battery, quality and reserved byte in order. Code 0 is in range. Codes 12 and 13 are valid observations below or above the operating limits. Limits themselves are inclusive.

## Semantics

- The result of `POST /api/validate` contains valid and rejected verdicts only. It consumes request budget and does not create a reading or receipt.
- `POST /api/batches` returns one outcome per input row. First valid observation wins for the channel, sensor and sequence. An identical 32-byte retry is a duplicate. Different bytes under that key are a conflict. A conflict refers to the retained row and cannot overwrite it. Invalid rows never reserve a key.
- The response index starts at zero. The UI labels rows starting at one. For a stored request, received = accepted + duplicates + conflicts + rejected. The excursion count is a subset of newly accepted records.
- A request with conflicting rows can still return HTTP 200. Row results are explicit. A malformed body fails before processing any row. The application returns 413 for excess length, 415 for the wrong media type and 400 for incomplete frames.
- The token bucket allows 72 requests immediately and restores six per second. Validation and storage share the channel’s budget. An exhausted budget returns 429 with `Retry-After`. Reads do not consume the write budget. Production needs a separate coarse ingress policy.
- Receipts include the original bytes and ordered outcomes. Retention covers the newest 64. Reads use descending insertion IDs for pagination. A lost HTTP response followed by a retry creates a second receipt but no second observation.

[Machine-readable HTTP contract](../contract/openapi.json) · [Encoder](../shared/protocol.ts) · [Operator demo client](../scripts/send.ts)

## Authentication

The CLI generates a packet and sends it only to the loopback server. Its local bearer credential selects the plant. Browser sessions use a signed HTTP-only cookie. Mutations check the exact origin and the CSRF token. The operator can write. The auditor can inspect and download existing receipts. The user can switch demo identities locally. There is no real account provisioning, key distribution service, remote revocation or permanent storage guarantee.
