# 6. API style, versioning and error format

- Status: Accepted
- Date: 2026-11-28

Closes the scope of issue #75 (and the closed duplicate #114).

## Context

`apps/api` will be consumed by very different clients:

- **Web (PWA)**, **Tauri desktop** and **Capacitor mobile**. One React codebase, three shells. Desktop and mobile apps live on user devices for months, so an old client will talk to a new server.
- **Third parties later**: scripts, other chess tools, maybe a public API. These are not TypeScript-only and we cannot ask them to upgrade on our schedule.
- **Public, anonymous pages** (player pages, game pages, opening tree for a position). These are read-heavy, identical for every visitor, and should be served by a CDN so that most requests never reach our single server (see [ARCHITECTURE](../ARCHITECTURE.md) and the hosting decision in ADR 0007 (hosting topology, proposed separately)).
- **One internal caller**: the Node API calls the Rust position-index service (opening tree, position and material search). This is a different boundary from the public one: one known caller, deployed together, latency sensitive.

Forces: typed clients without hand-written glue; a language-neutral contract; HTTP caching for public reads; large result sets (about 10M games, so some lists have millions of rows); imports that take minutes and must survive client retries; a solo maintainer who has to be able to debug it with `curl`.

## Options considered

| | REST + OpenAPI 3.1 | tRPC | GraphQL | gRPC / gRPC-web / Connect |
| --- | --- | --- | --- | --- |
| Typed client | Generated from the spec (openapi-typescript) | Inferred from server types, best DX | Generated from schema (codegen) | Generated from `.proto` |
| Non-TypeScript consumers | Yes, any language, any HTTP tool | No. TypeScript monorepo only, no stable contract | Yes, but clients need GraphQL tooling | Yes via protobuf, awkward for browsers and casual scripts |
| CDN / HTTP caching | Native: GET, URL is the cache key, ETag, `Cache-Control` | Queries are GET, but batched calls and a custom URL scheme make shared caching fragile | Usually `POST /graphql`; GET persisted queries are possible but need extra machinery | Binary POST. Connect supports GET for idempotent methods, gRPC-web does not |
| Public API and docs | OpenAPI gives docs, mocks, SDKs for free | No public contract | Self-documenting, but rate-limiting by cost is hard | Needs a gateway or Connect to be usable by third parties |
| Browser and Tauri/Capacitor | Plain `fetch` | Plain `fetch` | Plain `fetch` | gRPC-web needs a proxy; Connect works over `fetch` |
| Operational risk | Low | Low | Query-cost limits, N+1, depth attacks | Low internally, extra tooling externally |
| Fit for Kingside | Best | Good for an internal app, wrong for a public database | Overkill: our reads are a few fixed shapes | Right for the internal hop, wrong for the public edge |

Why not tRPC: it binds the contract to TypeScript, so the Rust service, third parties and a future public API cannot use it, and it gives no stable, versioned, documented contract. Why not GraphQL: its main benefit (clients choose fields across a deep graph) is small for us. Our reads are a handful of fixed shapes (game, player, opening tree, search results), and GraphQL makes the cacheability we want hard. Why not gRPC at the public edge: browsers, scripts and CDNs handle plain HTTP and JSON better.

## Decision

### 1. Public API: REST + JSON described by OpenAPI 3.1

- Routes are Fastify handlers with request and response schemas written in **zod**. The OpenAPI document is **generated from those schemas** (for example with `fastify-type-provider-zod` or `zod-openapi`), so code and spec cannot drift. The schemas are the single source of truth.
- The generated document is committed as `packages/api-client/openapi.json`. CI regenerates it and fails on a diff ("contract drift check"), so every contract change is visible in review.
- **`packages/api-client` is generated**: `openapi-typescript` produces types from the spec and `openapi-fetch` is the thin runtime used by web, desktop and mobile. No hand-written endpoint wrappers.
- Contract-first in spirit: changing an endpoint means changing the schema, which changes the committed spec, which shows up as a reviewable diff.

### 2. Internal API (Node to Rust): gRPC with protobuf, never exposed

- The position-index service exposes gRPC (Rust `tonic`). The Node API is the only caller. The `.proto` file lives in the repo and both sides generate code from it.
- Reasons: a binary, typed contract in both languages, per-call deadlines and cancellation, and streaming for large result sets. Neither CDN caching nor third-party access matters on this hop.
- **Protobuf types never leak into the public API.** The API maps them to public JSON schemas, so the internal API can change without a public version bump.
- Confidence is lower here than for the public API. If the Node gRPC client is painful, plain HTTP/JSON with a shared OpenAPI document is an acceptable fallback, since this boundary has one caller. A spike in the position-index issue should confirm this before the ADR is accepted.

### 3. Versioning: major version in the URL path

- All routes live under `/v1/...`. A breaking change means `/v2`, run side by side.
- Why the path and not a header: a URL is self-describing, trivially cacheable (the version is part of the cache key without needing `Vary`), easy to test with `curl`, and easy to route and rate-limit at a CDN. Header or media-type versioning is cleaner in theory but is invisible in logs, links and cache keys.
- **Non-breaking changes** need no new version: adding an endpoint, an optional request field, a response field, or an enum value that clients are told to treat as open. Clients **must ignore unknown fields**.
- **Breaking changes** (new major): removing or renaming a field or endpoint, changing a type or meaning, making an optional input required, tightening validation, changing the default sort or pagination semantics.
- **Deprecation policy**: once there are external consumers, a deprecated endpoint keeps working for at least 6 months after announcement. Deprecated responses carry `Deprecation` ([RFC 9745](https://www.rfc-editor.org/rfc/rfc9745)) and `Sunset` ([RFC 8594](https://www.rfc-editor.org/rfc/rfc8594)) headers plus a `Link: <...>; rel="deprecation"` to the migration note. Mobile builds can lag, so the shipped app's minimum supported API version is tracked in the release checklist. Before the first third-party release, this window is relaxed to "announce in the changelog".

### 4. Errors: RFC 9457 `application/problem+json`

Every non-2xx response has the body defined by [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457): `type`, `title`, `status`, `detail`, `instance`, plus our extensions `requestId` (matches the log line) and, for validation failures, `errors[]` with a JSON pointer per field. `type` is a stable URI that clients branch on (the domain below is a placeholder until we own one); `title` and `detail` are for humans and may change. One error shape for the API, the generated client and the docs.

### 5. Pagination: cursor-based

Lists return `{ "items": [...], "nextCursor": "..." }` and accept `?limit=` (default 50, max 100) and `?cursor=`. The cursor is opaque to clients (base64url of the last sort key plus a tiebreaker ID). A missing `nextCursor` means the end.

Why not offset: `OFFSET 5000000 LIMIT 50` makes Postgres walk and discard five million rows, so deep pages get slower linearly; and when games are inserted during paging, rows shift, so clients see duplicates or gaps. A cursor turns the query into `WHERE (sort_key, id) > ($1, $2) ORDER BY sort_key, id LIMIT 50`, which is an index seek that costs the same on page 1 and page 100,000, and stays stable while ingest writes new games. The cost: no "jump to page 37" and no cheap total count. We return `totalEstimate` only where it is cheap (from planner statistics or a cached count) and label it as an estimate. Small bounded lists (a user's repertoires) may use plain arrays.

### 6. Idempotency keys on unsafe creates

`POST` endpoints that start expensive or non-repeatable work, above all imports, accept an `Idempotency-Key` header (a client-generated UUID, following the [IETF draft](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/)). The server stores key, a hash of the request body and the response for 24 hours. A retry with the same key and body returns the original response (with `Idempotent-Replayed: true`); the same key with a different body returns 422 with a problem document. This matters because mobile networks drop connections after the server has already done the work. `PUT` and `DELETE` are idempotent by definition and need no key.

### 7. Caching and conditional requests

- **Public, anonymous `GET`s** (game, player, opening tree, public search) send `Cache-Control: public, max-age=<short>, stale-while-revalidate=<longer>` and a strong `ETag`. The ETag is derived from the content, or for the opening tree from the *index generation* plus the query, so it changes exactly when the answer can change. Clients and the CDN revalidate with `If-None-Match` and get `304 Not Modified` with no body.
- **Cache keys stay clean**: the API normalises query parameters (sorted, defaults filled in, FEN reduced to board, side to move, castling and en passant) and redirects or rejects non-canonical forms so that two equivalent queries share one cache entry.
- **Private and authenticated responses** send `Cache-Control: private, no-store` (or `private` with an ETag for the user's own data) and never share a cache with public ones. Anything that varies by `Authorization` must not be marked `public`.
- Complex searches that need a request body (position, material, pattern search) use `POST /v1/games/search`. They are safe and have no side effects, but are not cached by the CDN; the request body is canonicalised and the result cached server-side by hash instead.

### 8. Rate limiting

Limits apply per API key or user (authenticated), or per IP (anonymous), with stricter limits on search and import. Responses carry `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (the [IETF draft](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/); the names may change before it becomes an RFC, so we keep the emitting code in one place). A rejected request is `429` with a problem document and `Retry-After`. Requests served from the CDN never count, which is another reason to make public pages cacheable.

### 9. Naming conventions

- Paths: lowercase, plural nouns, kebab-case (`/v1/games`, `/v1/opening-tree`); IDs in the path (`/v1/games/{gameId}`). Actions that do not fit a resource become a noun for the job (`/v1/imports`), not a verb.
- JSON: camelCase keys; timestamps in RFC 3339 UTC; no `null` where omitting the key is clearer.
- IDs are opaque strings; clients must not parse them. Game IDs are not sequential integers, so enumeration is harder and storage can change.
- Query parameters are camelCase and flat (`white`, `minRating`, `result`). Sorting uses `sort=-date`.
- Long-running work returns `202 Accepted`, a `Location` header and a job resource that is polled.
- Position identity on the wire is the normalised FEN. The 64-bit Zobrist hash is an internal detail.

## Example exchanges

These are illustrative and become real only when the schemas land. The `type` URI base is a placeholder.

### Opening tree for a position (public, cacheable)

```http
GET /v1/opening-tree?fen=rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR%20b%20KQkq%20-&source=otb&minRating=2400 HTTP/1.1
Accept: application/json
```

```http
HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: public, max-age=300, stale-while-revalidate=86400
ETag: "idx-42-9f3a1c"
RateLimit-Limit: 120
RateLimit-Remaining: 117
RateLimit-Reset: 41

{
  "position": "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -",
  "total": 1843021,
  "moves": [
    { "san": "c5", "games": 612844, "white": 0.35, "draw": 0.40, "black": 0.25 },
    { "san": "e5", "games": 498102, "white": 0.37, "draw": 0.41, "black": 0.22 }
  ],
  "indexGeneration": 42
}
```

A later conditional request sends `If-None-Match: "idx-42-9f3a1c"` and gets `304 Not Modified` with no body, from the CDN if it is still fresh there or from the origin otherwise.

### Game search with cursor pagination

```http
GET /v1/games?white=Carlsen&result=1-0&sort=-date&limit=2 HTTP/1.1
```

```http
HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: public, max-age=60, stale-while-revalidate=600
ETag: "W/\"q-7c21\""

{
  "items": [
    { "id": "g_8Zk2Qw1d", "white": "Carlsen, Magnus", "black": "Nepomniachtchi, Ian", "result": "1-0", "date": "2025-07-14", "eco": "C42" },
    { "id": "g_3mV9Lp0s", "white": "Carlsen, Magnus", "black": "Firouzja, Alireza", "result": "1-0", "date": "2025-06-02", "eco": "B90" }
  ],
  "nextCursor": "eyJkIjoiMjAyNS0wNi0wMiIsImkiOiJnXzNtVjlMcDBzIn0"
}
```

The next page is `GET /v1/games?white=Carlsen&result=1-0&sort=-date&limit=2&cursor=eyJk...`. A bad cursor is a `400` problem document.

### Start an import (idempotent POST, asynchronous)

```http
POST /v1/imports HTTP/1.1
Authorization: Bearer <token>
Content-Type: application/json
Idempotency-Key: 6f1c9a52-3d0e-4b7e-9d8a-2c1f5e7a0b11

{ "source": "chess.com", "username": "hikaru", "since": "2025-01-01" }
```

```http
HTTP/1.1 202 Accepted
Location: /v1/imports/imp_5Qd7Xc2n
Cache-Control: no-store

{ "id": "imp_5Qd7Xc2n", "status": "queued", "source": "chess.com", "username": "hikaru" }
```

Retrying the identical request returns the same `202` and the same `id` (plus `Idempotent-Replayed: true`), so a dropped connection never starts two imports. If the source rate limits us:

```http
HTTP/1.1 429 Too Many Requests
Content-Type: application/problem+json
Retry-After: 30

{
  "type": "https://docs.kingside.example/problems/rate-limited",
  "title": "Too many requests",
  "status": 429,
  "detail": "Import requests are limited to 10 per hour. Try again in 30 seconds.",
  "instance": "/v1/imports",
  "requestId": "req_01JD8N4V2K"
}
```

## Consequences

- Public reads can be cached by browsers, a CDN and `stale-while-revalidate`, so most traffic never reaches the single origin server. This is a hard requirement given the hosting decision, and the main reason for REST.
- The OpenAPI file is a real artifact: public docs, third-party SDKs and mock servers come for free, and CI can check for breaking changes by diffing it.
- We give up tRPC's zero-boilerplate type inference. The cost is a generation step and a spec-drift check, which we accept in exchange for a language-neutral contract.
- We give up GraphQL's flexible field selection. If a client later needs one composite view, we add a purpose-built endpoint (a "backend for frontend" route) instead of a query language.
- Cursor pagination means no random page jumps and no exact totals; UI for large lists must be "load more" or infinite scroll, not numbered pages.
- Idempotency storage adds a small table (or Redis-like store) with a 24 hour TTL and a cleanup job.
- Two contract technologies (OpenAPI public, protobuf internal) means two toolchains to maintain. The benefit is that internal changes never become public versioning events.
- Not decided here: authentication scheme (cookies vs bearer tokens), exact rate-limit numbers, and the public URL of the problem-type documentation. Each gets its own issue.

## Rejected options

- **tRPC**: TypeScript only, no public contract. Revisit only if the API stays private forever.
- **GraphQL**: cache-hostile, high operational surface for few query shapes.
- **gRPC-web or Connect at the public edge**: poor fit for CDNs and third-party scripts. gRPC stays internal.
- **Header or media-type versioning**: invisible in logs and cache keys.
- **Offset pagination for large lists**: slow at depth and unstable under writes.
- **Ad hoc `{ "error": "message" }` envelopes**: each client would parse errors differently; RFC 9457 is a standard with library support.
