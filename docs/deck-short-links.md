# Optional first-party deck links

## Status and local review

Public builds still offer [portable v1/v2 links](deck-sharing-implementation-plan.md#portable-links). This draft has **no durable binding**. The repository contains Vercel functions and static assets. No existing authorized object store was available to test. The deployed handler reports creation disabled and returns 503 for a valid, unresolved code. It never hands out an instance-local link. No new account, plan, bucket, tracking service or production deployment is required to review the prototype.

After `npm run build`, run the preview on loopback from the repository root.

```sh
RAREBOX_LOCAL_DECK_LINKS=1 npm run preview -- --host 127.0.0.1
```

In PowerShell use `$env:RAREBOX_LOCAL_DECK_LINKS='1'` followed by `npm run preview -- --host 127.0.0.1`. Open the printed 127.0.0.1 address. In Deck Builder or a resolved meta deck choose **Share deck**, then **Create short link**. Open it in another profile on that machine. **Use full link** returns to the portable version. The local store expires when Vite stops. Restart without the flag to test the default path.

## Contract

- The share dialog first encodes the portable link locally. Only a deliberate click uploads the compressed bytes. Requests omit credentials and referrers and reject redirects. Offline, disabled, timed out, full or throttled stores leave the full link available. No retry on reconnect. No changes to Booth URLs, QR, remote displays, onboarding or saved decks.
- `POST /api/deck-links` accepts a same-origin `application/octet-stream` request. Check both declared and streamed sizes up to 5,850 bytes. Reject request content encodings. Decode v1 or v2 with the same 96 KiB ceiling, game allowlist, field and quantity checks, 250 rows and 2,000 copies. Reject URL payloads and URL-like labels. Re-encode only the public schema on the server, choosing the smaller valid representation. A required printing table failure stops creation. Bounded literal rows still support unpriced source entries. This validates structure and identity fields, not tournament legality or the existence of every custom label.
- Keys are the first 12 base64url characters of SHA-256 over `rarebox/deck/1/<attempt>/` followed by canonical compressed bytes. The path is 15 characters, including `/d/`. At one million unique decks, the probability of any initial collision is approximately 1.06 × 10⁻¹⁰. The store must create atomically or return existing bytes. Compare all bytes before reusing a code. Try attempts 0–7 deterministically, then fail closed. No overwrites or mutable destination. Order, quantities, language, set, finish, rarity and source status matter. Re-encoding differences across future compressor versions may yield another valid code. Existing snapshots stay readable.
- `GET /d/<code>` and HEAD validate the code, check the stored bytes against its address and decode before rendering. Browsers and crawlers receive the same escaped deck title, count, description, fixed icon and short canonical URL. No lookup redirects. The browser reads the token embedded in that HTML once, loads just the selected game and edits a private draft. Internal navigation or retry can request `GET /api/deck-links?lookup=<code>`. One session-storage slot keeps the latest public snapshot in that tab for a warmed offline reload. A cold short visit requires connectivity. The portable version remains independent of the link store.
- Successful reads are cached in process for five minutes, up to 64 entries. No negative cache. HTML and JSON use `private, no-store`. HTML also uses `noindex` and `no-referrer`. Invalid input returns 400, missing snapshots 404, unsupported methods 405, oversized bodies 413, wrong media 415, throttling 429 and unavailable storage 503. No exception details or caller-supplied destinations are returned.
- The local adapter caps stored bytes at 1 MiB and records at 1,000. It never evicts an assigned code to accept another deck. The handler admits four concurrent operations, 30 writes and 240 lookups per minute per process. Limits are aggregate. No account, IP key, visit counter, ownership, local deck ID, price or image URL is stored with a snapshot. The code is public and deterministic. A title can identify its author. Avoid names and personal details. Chat clients, browsers and infrastructure may retain the link.

## Measurements

Run `node scripts/evals/deck-share-benchmark.mjs --transfer` after building on Node 22.23.4. These lengths include `https://rarebox.io`. The short column models the production hostname with a locally tested code. No public short URL was minted.

| Public fixture | Copies | v1 | v2 | Short | Stored bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pokémon Dragapult ex | 60 | 811 | 324 | 33 | 218 |
| Magic Commander | 100 | 4,128 | 237 | 33 | 153 |
| Lorcana | 60 | 1,885 | 184 | 33 | 113 |
| One Piece | 51 | 799 | 296 | 33 | 197 |
| Riftbound | 56 | 948 | 171 | 33 | 103 |
| Yu-Gi-Oh! | 50 | 1,579 | 351 | 33 | 238 |

The benchmark compares all restored fields and both input versions. `node scripts/evals/deck-links.mjs` exercises concurrent creates, forced collisions, validation, quotas, cache expiry, missing keys, disabled storage and escaped crawler HTML. `node scripts/smoke/deck-share-smoke.mjs` uses the built preview, isolated Chromium profiles and controlled provider responses.

## Proposed binding, pending approval

Use **one private Cloudflare R2 Standard bucket** behind the existing Vercel code. The data model needs only one immutable object per code. No public object access, listing API, redirect service, separate database or user table. A same-platform [Vercel Blob store](https://vercel.com/docs/vercel-blob/usage-and-pricing) would simplify provisioning, but Hobby includes only 2,000 advanced and 10,000 simple operations per month. Reconsider that option if the team already pays for eligible capacity.

1. Confirm plan, shared quotas, retention and abuse removal policy with the maintainer. Approve a private bucket, narrowly scoped server-only credentials and separate preview resources. Keep default creation disabled until then. Do not reuse retired IDs or expose bucket URLs.
2. Implement the adapter with a bounded GET and [atomic conditional PutObject](https://developers.cloudflare.com/r2/api/s3/api/) using `If-None-Match: *`. On 412, fetch and compare the existing bytes. Use short timeouts and fail closed on uncertain results. Retry the same snapshot safely. Keep credentials and request bodies out of logs. Verify infrastructure logging and retention controls.
3. Before binding, enforce global request and byte limits across all replicas. The prototype's per-process counters cannot enforce a shared quota. Require a shared atomic reservation against approved record, retained-byte and monthly operation budgets, or a single admission service with equivalent guarantees. Reserve before writes, release unused reservations on confirmed duplicates, and stop creates on quota or limiter failure. Keep reads available within budget. Allow headroom for retries, bot traffic and other apps. Price any additional limiter before approval.
4. Exercise concurrent writes from different instances, restarts, redaction, missing/corrupt objects and limit exhaustion in an authorized preview. Enable the UI for the approved origin, replace the local-only notice with public retention terms, and avoid the local capability probe by using deployment configuration. Check a real short link in Discord and native mobile sharing before release. Keep a switch to stop writes without disabling existing reads.

## Cost model in USD

Assume N distinct new decks, each the measured 218 bytes, retained for all 30 days, and N uncached visits in that month. One successful conditional PUT per new deck, one GET per visit. HTML hydration saves a second GET. Each additional bot fetch or cold retry is another visit. A duplicate may add a conditional request and read but adds no stored bytes. Decimal GB throughout.

| New decks + visits | Stored GB-month | PUTs | GETs | R2 outbound GB | Storage | Writes | Reads | Egress |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 + 1,000 | 0.000218 | 1,000 | 1,000 | 0.000218 | $0 | $0 | $0 | $0 |
| 100,000 + 100,000 | 0.0218 | 100,000 | 100,000 | 0.0218 | $0 | $0 | $0 | $0 |
| 1,000,000 + 1,000,000 | 0.218 | 1,000,000 | 1,000,000 | 0.218 | $0 | $0 | $0 | $0 |

These figures assume the [R2 Standard monthly allowances](https://developers.cloudflare.com/r2/pricing/) are unused elsewhere. They include 10 GB-month, 1M Class A operations, 10M Class B operations and free egress. Beyond those allowances, round up to whole billing units at $4.50/M writes, $0.36/M reads and $0.0185/GB-month for new subscriptions from January 1, 2027. Earlier subscribers pay $0.015/GB-month until March 15, 2027. At 1M new objects the write allowance has no margin. Even 1M maximum-sized objects hold 5.85 GB of payload. Storage accumulates across months. Two such maximum-sized cohorts retained for an entire month total 11.7 GB-month, or $0.037 after the allowance at the new rate.

### Existing hosting is separate

The measured Dragapult creation body is 218 bytes and the returned JSON is 23 bytes. The built short HTML is 5,949 bytes uncompressed. One POST and one page GET therefore exchange 6,190 body bytes before HTTP compression and overhead. These are illustrative body-only subtotals, using the [Vercel transfer rates](https://vercel.com/docs/manage-cdn-usage) of $0.06/GB origin and $0.15/GB for metered data transfer, and [function invocation rates](https://vercel.com/docs/functions/usage-and-pricing) of $0.60/M before credits. Do not add the metered data column when Flat Rate CDN covers it.

| N create + visit pairs | Body GB | Origin at $0.06 | Metered data at $0.15 | Invocations | Invocation charge on Pro |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 0.00619 | $0.0003714 | $0.0009285 | 2,000 | $0.0012 |
| 100,000 | 0.619 | $0.03714 | $0.09285 | 200,000 | $0.12 |
| 1,000,000 | 6.19 | $0.3714 | $0.9285 | 2,000,000 | $1.20 |

[Hobby allowances](https://vercel.com/pricing) include 1M function invocations, 1M CDN requests, 100 GB data transfer and 10 GB origin transfer per month across usage. The first two body-only scenarios fit those numbers on an otherwise idle account. The 1M pairs scenario exceeds both request allowances even before static assets. Pro CPU starts at $0.128 per active hour and memory at $0.0106 per GB-hour. Actual bills also depend on region, plan, credits, headers, compression, retries, CPU, memory, limiter and unrelated traffic. Opening the editor can fetch existing app assets, game dictionaries, price feeds and images. For example, 1M cold Pokémon index downloads alone would add 232.073 GB for the current 232,073-byte dictionary. This cost already applies to portable v2 links. A crawler fetching HTML alone does not download that index.
