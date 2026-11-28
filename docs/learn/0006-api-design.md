# 0006 · API contracts, caching, pagination and idempotency

## The idea

An API is a **contract** between code that changes at different speeds. The server ships weekly. A phone app can stay installed for a year. A third-party script may never be updated. Good API design is mostly about keeping the contract stable while everything behind it moves. See [ADR 0006](../adr/0006-api-style.md) for the Kingside decision.

### Contract-first design

Write down the contract (schemas, routes, errors) as an artifact, and make code follow it, not the reverse. In Kingside the zod schemas generate an OpenAPI document, the document is committed, and `packages/api-client` is generated from it. A change to an endpoint therefore shows up as a diff in the spec during review, and CI can fail if the spec and the code disagree. Compare this with tRPC, where the contract is "whatever the TypeScript server currently exports": great for speed inside one repo, but there is nothing for a Rust service or a stranger's script to depend on.

### Internal vs external boundaries

The **external** API is a promise to people you cannot coordinate with: versioned, documented, conservative. The **internal** API (Node calling the Rust position service) has one caller deployed alongside it, so it can be a binary, fast, strict protobuf/gRPC contract that changes freely. The rule: never let internal types leak outwards. A mapping layer in the API turns internal shapes into public ones, and that layer is what you version.

### Why public APIs must be cacheable

A single server cannot serve every visitor to a popular player page. But the page is identical for everyone, so a CDN can answer from memory in tens of milliseconds close to the user, and our origin sees one request per cache lifetime instead of thousands. Cacheability is a design property: it needs `GET`, a clean URL as the cache key, and no per-user data in the response. A `POST /graphql` endpoint, or a response that varies by cookie but is marked public, silently destroys it.

### HTTP caching semantics, briefly

- `Cache-Control: max-age=N` says "reuse without asking for N seconds". `public` allows shared caches such as a CDN; `private` means only the user's own browser.
- `stale-while-revalidate=M` says "after expiry, you may serve the stale copy for M more seconds while you refresh it in the background". Users get speed, the origin gets a smooth load.
- `ETag` is a fingerprint of the response. The client replays it in `If-None-Match`; if unchanged, the server answers `304 Not Modified` with no body, saving bandwidth and CPU but still costing a round trip.
- `Vary` lists request headers that change the response. Every value multiplies cache entries, so avoid it for public data.
- Hardest part: **invalidation**. Kingside sidesteps most of it by putting an *index generation* number in the ETag, so entries expire when the underlying data changes and not before.

### Cursor vs offset pagination

Offset (`LIMIT 50 OFFSET 5000000`) makes the database count past five million rows to find the page, so the cost grows with depth, and an insert during paging shifts every later row so you see duplicates or miss rows. A **cursor** remembers where you were (`WHERE (date, id) < (last_date, last_id) ... LIMIT 50`), so the query is an index seek costing the same on every page and stable while rows are added. The trade is that you cannot jump to page 37 or cheaply know the exact total. Almost every large public API (GitHub, Stripe, Slack) uses cursors for this reason.

### Idempotency

An operation is idempotent if doing it twice has the same effect as doing it once. `GET`, `PUT` and `DELETE` are by definition. `POST` is not, which is a problem because networks fail *after* the server did the work but *before* the client heard back, so clients retry. An `Idempotency-Key` header lets the server recognise the retry and return the first result instead of, say, starting a second import. This is the same idea that makes ingest workers safe to re-run.

## How Kingside uses it

| Idea | Where |
| --- | --- |
| Contract-first | zod schemas to `openapi.json` to `packages/api-client` |
| Boundary | public REST/JSON vs internal gRPC to the Rust service |
| Cacheable | opening tree and game pages: `GET`, `ETag`, `stale-while-revalidate` |
| Cursor pagination | `GET /v1/games?cursor=...` over about 10M games |
| Idempotency | `POST /v1/imports` with `Idempotency-Key` |
| Errors | RFC 9457 problem documents everywhere |

## Try it

Run `curl -sI https://github.com` (or any big site) and read `cache-control`, `etag` and `vary`. Then repeat with `-H 'If-None-Match: <the etag>'` on a static asset and watch for `304`.

## Further reading

- [RFC 9111: HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111)
- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457)
- [Use the Index, Luke: paging through results](https://use-the-index-luke.com/no-offset)
- [Stripe: idempotent requests](https://docs.stripe.com/api/idempotent_requests)
- [Google API Improvement Proposals](https://google.aip.dev/)
