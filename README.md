# Kingside

[![CI](https://github.com/ice-009/kingside/actions/workflows/ci.yml/badge.svg)](https://github.com/ice-009/kingside/actions/workflows/ci.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)

A chess database and game-review platform for web, desktop and mobile.

- **Database**: millions of over-the-board games, an opening tree, search by position, material, pawn structure and pattern, player profiles, opponent preparation, and personal annotated databases. The scope is that of ChessBase.
- **Review**: import your chess.com or Lichess games and get an engine review that also knows master practice: where you left theory, what the masters played, and model games for your pawn structure.

> **Project status: M0 (groundwork).** Nothing is released yet. The monorepo, tooling, CI and Rust workspace exist; the product code starts now. Throughout this README every part is marked **Built**, **Decided** (an accepted ADR, not built yet) or **Planned** (tracked in an issue). See the [roadmap](#roadmap) and the [issues](https://github.com/ice-009/kingside/issues).

Kingside is also built as a learning project: every pull request explains the system-design ideas behind it, and the [learning notes](docs/learn/README.md) collect them.

## Contents

- [Status at a glance](#status-at-a-glance)
- [Features](#features)
- [System architecture](#system-architecture)
  - [System context](#system-context)
  - [Containers](#containers)
  - [Deployment topology](#deployment-topology)
  - [One app, three platforms](#one-app-three-platforms)
- [Data flows](#data-flows)
  - [Ingest pipeline](#ingest-pipeline)
  - [Game review](#game-review)
  - [Opening-tree query](#opening-tree-query)
  - [Importing your games](#importing-your-games)
- [Storage and indexing](#storage-and-indexing)
  - [Where data lives](#where-data-lives)
  - [Compact game encoding](#compact-game-encoding)
  - [Zobrist hashing](#zobrist-hashing)
  - [Position index](#position-index)
  - [Material, structure and pattern search](#material-structure-and-pattern-search)
  - [Capacity estimate](#capacity-estimate)
- [Review engine](#review-engine)
- [Data model](#data-model)
- [API design](#api-design)
- [Repository structure](#repository-structure)
- [Tech stack](#tech-stack)
- [Build system](#build-system)
- [CI/CD and branch protection](#cicd-and-branch-protection)
- [Development workflow](#development-workflow)
- [Getting started](#getting-started)
- [Roadmap](#roadmap)
- [Architecture decisions](#architecture-decisions)
- [Data sources and licensing](#data-sources-and-licensing)
- [Security and privacy](#security-and-privacy)
- [Learning path](#learning-path)
- [Documentation](#documentation)
- [License](#license)

## Status at a glance

| Area | Status | Where |
| --- | --- | --- |
| Monorepo (pnpm workspaces, Turborepo, strict TypeScript presets) | **Built** | #336 |
| Lint and format (Biome), tests and coverage (Vitest) | **Built** | #337 |
| Cargo workspace, Rust CI, licence policy (cargo-deny) | **Built** | #342 |
| Web app scaffold: Vite, React 19, lazy routes, app shell | **Built** | #22 |
| CI with aggregate `ci` check, PR-title check, protected `main` | **Built** | [CI/CD](#cicd-and-branch-protection) |
| Board renderer: chessground behind a `Board` contract | **Decided** | [ADR 0004](docs/adr/0004-board-renderer.md) |
| App Store distribution of AGPL code: exception for our code | **Decided** | [ADR 0005](docs/adr/0005-app-store-distribution.md), [LICENSE-EXCEPTIONS](LICENSE-EXCEPTIONS) |
| API style: REST + OpenAPI, gRPC internally | **Decided** | [ADR 0006](docs/adr/0006-api-style.md) |
| Hosting: one dedicated server behind a CDN | **Decided** | [ADR 0007](docs/adr/0007-hosting-topology.md) |
| chess-core: rules, FEN/PGN, Zobrist, move encoding | Planned (M0) | Epic #56 |
| Ingest, Postgres schema, header search, OTB opening tree | Planned (M1) | Epics #1, #2, #4 |
| Game review MVP, first public release | Planned (M2) | Epics #58, #62, #66, #70 |
| Position, material, structure and pattern search | Planned (M3) | Epics #3, #5, #6 |
| Accounts, sync, personal databases, repertoire | Planned (M4) | Epics #57, #61, #64 |
| Opponent prep, insights, AI coach, paid tier | Planned (M5) | Epics #68, #72, #74 |
| Desktop and mobile store releases | Planned (M6) | Epics #8, #9, #10 |

## Features

### Database (ChessBase scope)

| Feature | What it does | Milestone | Epic |
| --- | --- | --- | --- |
| Game store | PGN import, deduplication, player-name merging by FIDE ID, events and crosstables | M1 | #1, #5 |
| Opening tree | For any position: moves played, game counts, win/draw/loss, average rating, performance, last played, trend by year; filters by rating, years, OTB or online, speed | M1 | #4 |
| Header search | Player, colour, opponent, event, year, ECO, result, rating, length | M1 | #3 |
| Position search | The exact position at **any** move, not only the opening | M3 | #3 |
| Material search | For example "rook against bishop and two pawns, queens off" | M3 | #3 |
| Pawn-structure search | IQP, Carlsbad, Maroczy, hanging pawns, Stonewall and more | M3 | #3 |
| Pattern search | For example "knight on f5 with a pawn on e4", "Bxh7+ sacrifice" | M3 | #3 |
| Player profiles | Rating history, repertoire per colour, scores by opening, best wins, head-to-head | M3 | #5 |
| Novelty finder | The first move of a game that is not in the database | M3 | #4 |
| Shared eval cache | Engine evaluations stored by position and shared by all users | M3 | #6 |
| Tablebases | Perfect play with seven or fewer pieces | M3 | #6 |
| Personal databases | Upload, annotate (variations, symbols, comments, arrows), export | M4 | #61 |
| Repertoire | Build a repertoire tree, drill it with spaced repetition, get told when a game leaves it | M4 | #64 |
| Opponent prep | For a FIDE player or an online username: their tree, where they leave theory, weak lines against your repertoire | M5 | #68 |

### Review (chess.com and Lichess games)

| Feature | What it does | Milestone | Epic |
| --- | --- | --- | --- |
| Import | chess.com or Lichess username, PGN paste, or game link | M2 | #58 |
| Engine passes | Quick pass in under a second, deep pass, two-line pass for only moves | M2 | #62 |
| Move grades | Brilliant, Great, Book, Best, Excellent, Good, Inaccuracy, Mistake, Miss, Blunder | M2 | #62 |
| Report | Accuracy, estimated game rating, accuracy per phase, eval graph, key moments, clock use | M2 | #66 |
| Explanations | What your move allowed (hung piece, fork, pin, mate threat), why the best move works | M2 | #62 |
| Retry | Go back before a mistake and find the better move yourself | M2 | #66 |
| Database-powered | Theory departure ("masters play ...Nd7 here and score 58%"), structure and model games, novelties in your game | M2 to M3 | #70 |
| Puzzles from mistakes | Your own errors become spaced-repetition puzzles | M4 | #64 |
| Insights | Patterns across many games: weak openings, phase, time pressure, conversion, tilt | M5 | #74 |
| AI coach | Optional plain-language summary (paid tier) | M5 | #74 |

## System architecture

### System context

Who and what Kingside talks to. Only allowed data sources are ingested (see [data sources](#data-sources-and-licensing)).

```mermaid
flowchart LR
  player([Chess player])
  coach([Coach or titled player preparing])
  subgraph kingside [Kingside]
    apps["Web, desktop and mobile apps"]
    backend["API, database and position index"]
  end
  chesscom[(chess.com Public API)]
  lichess[(Lichess API, broadcasts and monthly dumps)]
  fide[(FIDE rating lists)]
  tb[(Lichess tablebase API)]

  player --> apps
  coach --> apps
  apps <--> backend
  backend -->|user's own games| chesscom
  backend -->|user's games, broadcasts, CC0 dumps| lichess
  backend -->|player identity and ratings| fide
  backend -->|7-piece endgames| tb
```

### Containers

Every deployable part and how they connect. Solid boxes run on the server; clients run on the user's device.

```mermaid
flowchart TB
  subgraph clients [Clients: one React + TypeScript app]
    web["Web app (PWA)<br/>Stockfish WASM in workers<br/>IndexedDB"]
    desk["Desktop (Tauri 2)<br/>native Stockfish sidecar<br/>SQLite"]
    mob["Mobile (Capacitor)<br/>native Stockfish plugin<br/>SQLite"]
  end

  cdn["CDN edge<br/>static assets + cached public GETs"]

  subgraph server [Server]
    api["Node API (Fastify)<br/>REST + OpenAPI /v1<br/>auth, imports, personal DBs, billing"]
    queue["Job queue (pg-boss)"]
    ingest["Ingest workers (Rust)<br/>parse, dedupe, identity, encode"]
    pos["Position index (Rust)<br/>RocksDB<br/>opening tree, position, material,<br/>structure and pattern search"]
    pg[("Postgres<br/>games, players, events, users,<br/>annotations, repertoires, eval cache")]
    names["Name search<br/>Meilisearch or pg_trgm"]
    obj[("Object storage<br/>uploads, raw PGN archive")]
  end

  web & desk & mob -->|HTTPS| cdn
  cdn -->|cache miss| api
  api --> pg
  api --> names
  api -->|gRPC| pos
  api --> queue
  queue --> ingest
  ingest --> pg
  ingest --> pos
  ingest --> names
  api --> obj
  ingest --> obj
```

| Container | Responsibility | Language | Status |
| --- | --- | --- | --- |
| `apps/web` | The app itself; also the UI that desktop and mobile embed | TypeScript, React, Vite | Placeholder (#22) |
| `apps/desktop` | Tauri 2 shell: native engine, local SQLite, `.pgn` files, auto-update | Rust + TypeScript | Placeholder (#125) |
| `apps/mobile` | Capacitor shell for iOS and Android: native engine, SQLite, share sheet | TypeScript + Swift/Kotlin plugins | Placeholder (#280) |
| `apps/api` | Public HTTP API, auth, imports, personal databases, billing | TypeScript, Fastify | Placeholder (#79) |
| `services/position-index` | Opening tree and every board-based search | Rust, RocksDB | Placeholder crate (#92, #96) |
| `services/ingest` | Turns PGN from allowed sources into indexed games | Rust | Placeholder crate (#16) |
| Postgres | Relational source of truth | SQL | Planned (#13) |
| CDN | Static assets and cacheable public API responses | n/a | Decided (ADR 0007) |

### Deployment topology

**Decided** in [ADR 0007](docs/adr/0007-hosting-topology.md): one dedicated server for everything stateful, behind a CDN, with backups in another datacentre. A single box is a deliberate, priced trade-off; the ADR has the recovery plan and the scaling path.

```mermaid
flowchart LR
  user[Browser, desktop, mobile] --> cdn[Cloudflare CDN]
  cdn -->|static assets| pages[Static web build]
  cdn -->|"cache miss, /v1"| api
  subgraph box [Hetzner AX42: one dedicated server]
    api[Node API] --> pg[(Postgres)]
    api --> pos[Position index, RocksDB]
    ing[Ingest workers] --> pg
    ing --> pos
  end
  box -->|WAL archive every 5 min, weekly checkpoints| sb[(Storage Box, other datacentre)]
  staging["Staging VM, about 1% of data"] -.same deploy script.- box
```

| Property | Target | How |
| --- | --- | --- |
| RPO (data you can lose) | 5 minutes | Continuous Postgres WAL archiving (`archive_timeout = 300`) |
| RTO (time to recover the box) | About 4 hours | New server + Ansible + base backup + WAL replay + index checkpoint copy |
| Availability goal | 99.5% per month (3.65 h downtime budget) | CDN serves stale public pages if the origin is down |
| Launch cost | About EUR 117 per month | Server, storage box, staging VM |

The RocksDB index is a **derived** store: it can always be rebuilt from Postgres and the raw PGN archive, so losing it costs time, not data.

### One app, three platforms

The UI is written once. Desktop and mobile wrap the same web build and swap in native implementations through a platform interface (`packages/platform`, #119).

```mermaid
flowchart TB
  subgraph shared [Shared TypeScript packages]
    ui["@kingside/ui<br/>tokens, components, Board"]
    review["@kingside/review<br/>analysis passes, grades, report"]
    engine["@kingside/engine<br/>UCI interface"]
    core["@kingside/chess-core<br/>rules, PGN, hashing, encoding"]
    client["@kingside/api-client<br/>generated from OpenAPI"]
    platform["@kingside/platform<br/>storage, engine, files, notifications"]
  end
  webapp["apps/web (Vite build)"] --> ui & review & client & platform
  review --> engine --> core
  review --> core
  tauri["apps/desktop: Tauri 2"] -->|embeds the web build| webapp
  cap["apps/mobile: Capacitor"] -->|embeds the web build| webapp
  platform -.web.-> idb["IndexedDB + Stockfish WASM"]
  platform -.desktop.-> sqlite1["SQLite + native Stockfish over UCI stdio"]
  platform -.mobile.-> sqlite2["SQLite plugin + native Stockfish plugin"]
```

| Platform | Shell | Engine | Local storage | Offline |
| --- | --- | --- | --- | --- |
| Web | PWA (service worker, install prompt) | Stockfish WASM, multithreaded when cross-origin isolated (COOP/COEP) | IndexedDB | App shell and saved games |
| Desktop (macOS, Windows, Linux) | Tauri 2 | Native Stockfish sidecar, or any UCI engine you add | SQLite + local position index | Yes |
| Mobile (iOS, Android) | Capacitor | Native Stockfish plugin, WASM fallback | SQLite | Yes |

## Data flows

### Ingest pipeline

How a PGN file becomes searchable games (epic #1). Every step is **idempotent**: re-running a job with the same input changes nothing, so a crashed job is simply retried.

```mermaid
flowchart LR
  src["Allowed source<br/>Lichess broadcast, CC0 dump,<br/>FIDE list, user upload"] --> fetch["Fetch<br/>(resumable, rate limited)"]
  fetch --> parse["Stream-parse PGN<br/>(bounded memory)"]
  parse --> valid{"Legal moves?<br/>Valid headers?"}
  valid -- no --> report["Data-quality report"]
  valid -- yes --> norm["Normalise<br/>event, site, date, round"]
  norm --> dedupe{"Duplicate?<br/>move-sequence hash<br/>+ fuzzy headers"}
  dedupe -- yes --> merge["Merge metadata into<br/>the existing game"]
  dedupe -- no --> ident["Resolve players<br/>FIDE ID, fuzzy name,<br/>manual overrides"]
  ident --> enc["Encode moves<br/>~1 byte per move"]
  enc --> pg[("Postgres<br/>game row + blob")]
  pg --> idx["Update position index<br/>Zobrist postings + tree aggregates"]
  pg --> nm["Update name search"]
```

| Step | Design point | Issue |
| --- | --- | --- |
| Fetch | Resumable downloads and cursors, so a restart continues instead of starting over | #16, #28 |
| Parse | Streaming parser with backpressure: multi-GB `.pgn.zst` files never load into memory | #106, #31 |
| Deduplicate | Content hash of the move sequence finds exact duplicates in O(1); fuzzy header match catches the rest | #19 |
| Identity | One person may appear as "Carlsen, M", "Magnus Carlsen" and "Carlsen,Magnus"; FIDE ID first, then fuzzy matching, then a manual override table | #20, #23 |
| Index | Index updates are incremental, so new games appear without a full rebuild | #105 |

### Game review

The review runs the engine **on the user's device** (epic #62), so the server never pays for analysis. Results stream to the screen as each pass finishes.

```mermaid
sequenceDiagram
  actor U as User
  participant App as Client app
  participant W as Engine workers (Stockfish)
  participant API as Kingside API
  participant Tree as Position index

  U->>App: Pick a game (username list, PGN or link)
  App->>API: GET cached evals for these positions
  API-->>App: Known evals (shared eval cache)
  App->>W: Quick pass, shallow depth, every move
  W-->>App: Evals in under 1 s, first grades on screen
  App->>Tree: Opening tree for the first moves
  Tree-->>App: Book moves, where you left theory
  App->>W: Deep pass on critical positions
  App->>W: Two-line pass to detect only moves
  W-->>App: Refined evals and best lines
  App->>App: Grade moves, accuracy, phases, key moments, explanations
  App->>API: POST new evals to the shared cache
  App-->>U: Report, eval graph, retry mode
```

### Opening-tree query

The most frequent read (epic #4). Most requests never reach the server because public trees are cacheable at the CDN ([ADR 0006](docs/adr/0006-api-style.md)).

```mermaid
sequenceDiagram
  participant C as Client
  participant E as CDN edge
  participant A as Node API
  participant P as Position index (Rust)
  participant R as RocksDB

  C->>E: GET /v1/opening-tree?fen=...&source=otb&minRating=2400
  alt cached and fresh
    E-->>C: 200 from edge cache
  else miss or stale
    E->>A: forward, If-None-Match: "gen-412:..."
    A->>A: Normalise FEN, compute Zobrist hash
    A->>P: gRPC Tree(hash, filters), with deadline
    P->>R: Point lookup of pre-aggregated stats
    alt rare position (below threshold N)
      P->>R: Read posting list, aggregate on demand
    end
    P-->>A: Moves, W/D/L, average rating, top games
    A-->>E: 200 + ETag + Cache-Control: public, stale-while-revalidate
    E-->>C: 200
  end
```

The ETag is derived from the **index generation** plus the normalised query, so a cached answer is invalidated exactly when new games could change it.

### Importing your games

Imports are long-running and must survive flaky mobile networks, so they use an **idempotency key** and a job resource ([ADR 0006](docs/adr/0006-api-style.md)).

```mermaid
sequenceDiagram
  participant App as Client
  participant API as Kingside API
  participant Q as Job queue
  participant CC as chess.com Public API

  App->>API: POST /v1/imports {source: chesscom, username}<br/>Idempotency-Key: 7c1e...
  API->>API: Key seen with the same body? Replay stored response
  API->>Q: Enqueue import job
  API-->>App: 202 Accepted, Location: /v1/imports/imp_123
  Q->>CC: GET monthly archives (ETag, rate limited, identified user agent)
  CC-->>Q: Games as PGN
  Q->>Q: Parse, store, mark ready for review
  App->>API: GET /v1/imports/imp_123
  API-->>App: {status: done, games: 87}
```

## Storage and indexing

### Where data lives

| Store | Holds | Why this store |
| --- | --- | --- |
| Postgres | Games (metadata + encoded moves), players, events, users, annotations, repertoires, eval cache, jobs | Relational integrity, transactions, rich header queries |
| RocksDB (position index) | Zobrist hash to game-ID posting lists, pre-aggregated opening-tree stats | Sorted key-value store on local NVMe: very fast point and range reads, compact on disk |
| Meilisearch or pg_trgm | Player and event names | Typo-tolerant prefix search (choice in #128) |
| Object storage | User uploads, raw PGN archive, Lichess dumps | Large immutable blobs |
| Client: IndexedDB or SQLite | Saved games, finished reviews, settings, sync queue | Offline use and instant reopen |

### Compact game encoding

**Planned** (#111, #15). Instead of storing SAN text, store each move as its **index in the sorted list of legal moves** in that position.

- The most legal moves any reachable position has is 218, so every move fits in **one byte** (0 to 255).
- An average game of about 80 plies is about **80 bytes**, against roughly 400 to 500 bytes of SAN text.
- Decoding replays the game: generate legal moves, take the n-th. That is why move generation in chess-core must be both correct (perft-tested, #143) and fast.
- It doubles as validation: an encoded game is legal by construction.

```text
position:  start                      legal moves sorted: [a3, a4, b3, b4, ..., e4, ..., Nh3]
move:      e4                         index of e4 in that list, say 13 (illustrative)
stored:    0x0D                       one byte instead of "e4 " in a text file
```

### Zobrist hashing

**Built** (#117: hashing, tests and shared vectors; incremental make/unmake wiring lands with move generation, #73). Every position gets a 64-bit fingerprint, so "find this position" becomes a hash lookup.

- Pick a fixed random 64-bit number for every (piece, square) pair, plus side to move, castling rights and the en-passant file. The hash of a position is the XOR of the numbers for everything on the board.
- XOR is its own inverse, so making a move updates the hash in O(1): XOR out the piece on the old square, XOR it in on the new one.
- The keys are Polyglot-compatible, so hashes match the standard opening-book format (the en-passant file is hashed only when a pawn of the side to move stands beside the pushed pawn), and the TypeScript and Rust implementations are tested against shared vectors in `packages/chess-core/test-vectors/zobrist.json` (#130). Background: [learning note 0013](docs/learn/0013-hashing-for-identity.md).
- **Collisions**: two different positions can share a hash. By the birthday bound, with n distinct positions the chance of at least one collision is about n² / 2⁶⁵. For n = 10⁹ that is 10¹⁸ / 3.7 × 10¹⁹ ≈ **2.7%** across the whole database, and any single lookup is essentially never wrong. Exact search verifies candidates by replaying the game, so a collision can never produce a wrong result, only a wasted check.

### Position index

**Planned** (epic #2); the storage engine was chosen by the benchmark in #92 ([ADR 0008](docs/adr/0008-position-index-storage-engine.md)). The design follows Lichess's open-source [lila-openingexplorer](https://github.com/lichess-org/lila-openingexplorer).

```mermaid
flowchart LR
  q["Query: position FEN"] --> h["Zobrist hash<br/>e.g. 0x823C9B50FD114196"]
  h --> agg{"Pre-aggregated?<br/>(at least N games)"}
  agg -- yes --> tree["tree:{hash}:{bucket}<br/>move, count, W/D/L,<br/>rating sum, last year"]
  agg -- no --> post["pos:{hash}<br/>posting list of game IDs"]
  post --> fly["Aggregate on demand"]
  tree --> out["Opening tree response"]
  fly --> out
  post --> games["Exact position search:<br/>these games reached it"]
```

Key layout (sketch, finalised in #96):

| Key | Value | Used for |
| --- | --- | --- |
| `pos:{hash}` | Sorted game IDs that reached the position (delta + varint or roaring-bitmap compressed) | Exact position search, rare-position trees |
| `tree:{hash}:{source}:{ratingBand}` | Per next move: count, wins, draws, losses, rating sum, last year | Opening tree in one point read |
| `meta:generation` | Monotonic index generation number | ETags and cache invalidation |

Why postings compress well: game IDs in a list are sorted, so store the **gaps** instead of the IDs. IDs `1000, 1003, 1010, 1011` become `1000, 3, 7, 1`, and small gaps fit in one varint byte each. Search engines store their inverted indexes the same way.

**OTB and online games are treated differently.** Over-the-board games are indexed per game, so every search can return the games themselves. Lichess online games (billions) are stored only as aggregate trees per rating band and speed (#120): you can see what 2000-rated blitz players play, but not search those games one by one.

### Material, structure and pattern search

**Planned** (#144, #148, #159). Replaying every game for every query is too slow, so search filters first and verifies second.

```mermaid
flowchart LR
  qry["Query<br/>e.g. R vs B+2P,<br/>queens off"] --> sig["Prefilter<br/>material signature index<br/>pawn-structure hash index"]
  sig --> cand["Candidate games<br/>(small fraction)"]
  cand --> replay["Replay with bitboard<br/>move generator"]
  replay --> check{"Exact condition<br/>holds at some ply?"}
  check -- yes --> hit["Result + ply"]
  check -- no --> drop["Discard"]
```

- **Material signature**: for each game, the set of material balances it passed through, indexed so "R vs B+2P" returns only games that ever had that balance.
- **Pawn-structure hash**: a hash of pawn placement only, plus a catalogue of named structures (IQP, Carlsbad, Maroczy, hanging pawns, Stonewall, #153).
- **Pattern DSL**: conditions like "white knight on f5 and white pawn on e4 within 10 plies", verified on the candidates (#159).

### Capacity estimate

**Decided** in [ADR 0007](docs/adr/0007-hosting-topology.md), where the arithmetic is shown in full. Headline numbers (estimates):

| Quantity | Estimate |
| --- | --- |
| OTB games | About 10 million |
| Plies per game | About 80, so about 800 million position postings |
| Encoded moves | About 80 bytes per game, under 1 GB in total |
| Total disk at launch | About 170 GB nominal, 615 GB worst case (the Lichess aggregate size is the least certain part and is measured before it is ingested) |
| RAM | 64 GB is enough at launch |

## Review engine

**Planned** (epic #62, spec in #185, calibration against chess.com in #239).

Engine scores in centipawns are not what a human feels: +5 versus +6 doesn't matter, but 0 versus +1 does. So moves are graded by how much **winning chance** they lose. The starting point is Lichess's published formulas (in its `lila` source), to be confirmed and calibrated:

```text
win%(cp)  = 50 + 50 × (2 / (1 + e^(−0.00368208 × cp)) − 1)      # cp from the mover's side, mate mapped to ±100%
loss      = win%(before) − win%(after)                           # percentage points lost by the move
accuracy  = 103.1668 × e^(−0.04354 × loss) − 3.1669              # per move, clamped to 0..100
game accuracy = mix of the volatility-weighted mean and the harmonic mean of the per-move accuracies
```

How one move gets its grade:

```mermaid
flowchart TD
  m[Played move] --> book{"In the opening tree<br/>with enough master games?"}
  book -- yes --> B[Book]
  book -- no --> best{"Same as engine best?"}
  best -- yes --> only{"Only good move?<br/>2-line pass: second line<br/>much worse"}
  only -- yes --> sac{"Sound sacrifice<br/>of material?"}
  sac -- yes --> BR[Brilliant]
  sac -- no --> GR[Great]
  only -- no --> BE[Best]
  best -- no --> lossq{"Win% lost"}
  lossq -- "< t1" --> EX[Excellent]
  lossq -- "t1..t2" --> GO[Good]
  lossq -- "t2..t3" --> IN[Inaccuracy]
  lossq -- "t3..t4" --> MI[Mistake]
  lossq -- "≥ t4" --> BL[Blunder]
  lossq -. "opponent's error<br/>left unpunished" .-> MS[Miss]
```

The thresholds t1 to t4 are not guessed: they are set in the classification spec (#185) and tuned on a few hundred games so grades match what chess.com users expect (#239).

Explanations come from detectors, not from a language model: tactical motifs (hanging piece, fork, pin, skewer, discovered attack, back rank, overloaded defender, trapped piece; #250, #255) and positional heuristics (outposts, open files, passed pawns, king safety, development; #259).

## Data model

**Planned**: this is the initial sketch the schema work in #13 starts from, not the final schema.

```mermaid
erDiagram
  SOURCE ||--o{ GAME : supplies
  EVENT ||--o{ GAME : contains
  PLAYER ||--o{ GAME : "plays white"
  PLAYER ||--o{ GAME : "plays black"
  PLAYER ||--o{ PLAYER_ALIAS : "known as"
  PLAYER ||--o{ RATING : "rated"
  USER ||--o{ COLLECTION : owns
  COLLECTION ||--o{ COLLECTION_GAME : lists
  GAME ||--o{ COLLECTION_GAME : "appears in"
  USER ||--o{ ANNOTATION : writes
  GAME ||--o{ ANNOTATION : "annotated by"
  USER ||--o{ REPERTOIRE : builds
  REPERTOIRE ||--o{ REPERTOIRE_NODE : "tree of"
  USER ||--o{ IMPORT_JOB : starts
  USER ||--o{ REVIEW : requests
  GAME ||--o{ REVIEW : "reviewed in"
  USER ||--o{ LINKED_ACCOUNT : links

  GAME {
    string id PK "opaque, not sequential"
    string white_id FK
    string black_id FK
    string event_id FK
    string source_id FK
    int result "1-0, 0-1, 1/2"
    date played_on
    string eco
    int white_elo
    int black_elo
    int plies
    bytes moves "about 1 byte per move"
    bytes move_seq_hash "dedupe key"
  }
  PLAYER {
    string id PK
    string fide_id "unique when known"
    string name
    string title
    string federation
  }
  EVENT {
    string id PK
    string name
    string site
    date start_date
    string time_control
  }
  RATING {
    string player_id FK
    date list_month
    int standard
    int rapid
    int blitz
  }
  EVAL_CACHE {
    bigint zobrist PK
    int depth
    int cp
    int mate
    string pv
    string engine_version
  }
  REPERTOIRE_NODE {
    string id PK
    string repertoire_id FK
    bigint zobrist
    string move
    string note
    float fsrs_stability
    date due_on
  }
```

Users' personal data (collections, annotations, repertoires, reviews) is private by default and syncs across devices with per-record versions (#158).

## API design

**Decided** in [ADR 0006](docs/adr/0006-api-style.md).

| Concern | Decision | Why |
| --- | --- | --- |
| Public style | REST + JSON described by OpenAPI 3.1, generated from zod schemas | Cacheable by URL at the CDN, usable by any client, one source of truth for code and spec |
| Client | `@kingside/api-client` generated with `openapi-typescript` + `openapi-fetch` | No hand-written wrappers to drift; contract changes show up as a diff |
| Internal hop | gRPC (Rust `tonic`) from the Node API to the position index, never public | Typed binary contract, deadlines, streaming |
| Versioning | `/v1/...` in the path; additive changes need no new version | Visible in logs, links and cache keys |
| Errors | RFC 9457 `application/problem+json` with `requestId` | One error shape everywhere |
| Pagination | Cursor-based: `{ items, nextCursor }` | Constant cost per page and stable while new games arrive, unlike `OFFSET` |
| Retries | `Idempotency-Key` header on `POST` imports | A retried request never starts a second import |
| Caching | `ETag` + `Cache-Control: public, stale-while-revalidate` on public reads | Most reads served by the edge |
| Rate limits | `RateLimit-*` headers, `429` + `Retry-After` | Clients can back off politely |

Representative endpoints (illustrative until the schemas land):

| Method and path | Purpose | Cacheable |
| --- | --- | --- |
| `GET /v1/opening-tree?fen=…&source=otb&minRating=2400` | Opening tree for a position | Yes, public |
| `GET /v1/games/{gameId}` | One game with headers and moves | Yes, public |
| `GET /v1/games?white=…&year=…&cursor=…` | Header search | Yes, public |
| `POST /v1/games/search` | Position, material, structure or pattern search (query in the body) | Server-side by query hash |
| `GET /v1/players/{playerId}` | Player profile | Yes, public |
| `POST /v1/imports` | Start importing a user's chess.com or Lichess games | No (idempotency key) |
| `GET /v1/imports/{importId}` | Import progress | Private |
| `PUT /v1/evals/{zobrist}` | Contribute an engine evaluation to the shared cache | No |

## Repository structure

```text
kingside/
├── apps/
│   ├── web/                 @kingside/web         React + Vite app, the UI for every platform      (scaffold built, #22)
│   ├── api/                 @kingside/api         Fastify HTTP API, runs TypeScript directly on Node 26 (placeholder, #79)
│   ├── desktop/             @kingside/desktop     Tauri 2 shell                                    (stub, #125)
│   └── mobile/              @kingside/mobile      Capacitor iOS/Android shell                      (stub, #280)
├── packages/
│   ├── chess-core/          rules, FEN/PGN, Zobrist hashing, move encoding                        (placeholder, #69)
│   ├── engine/              UCI engine interface, Stockfish adapters                              (placeholder, #78)
│   ├── review/              analysis passes, move grades, accuracy, explanations                  (placeholder, #185)
│   ├── ui/                  design tokens, components, Board                                      (placeholder, #160)
│   ├── api-client/          client generated from the OpenAPI spec                                (placeholder, #83)
│   └── tsconfig/            shared TypeScript presets: base, library, node, react-app             (built)
├── services/
│   ├── position-index/      Rust crate kingside-position-index                                    (placeholder, #92)
│   │   └── bench/           Rust crate kingside-position-index-bench: storage-engine benchmark (#92)
│   └── ingest/              Rust crate kingside-ingest                                            (placeholder, #16)
├── scripts/                 repo scripts, e.g. check-workspaces.ts (asserts the layout above)
├── test/                    shared Vitest config factory, test helpers, fixtures
├── docs/
│   ├── ARCHITECTURE.md      target architecture in prose
│   ├── ROADMAP.md           milestones and exit criteria
│   ├── DATA_SOURCES.md      every data source and its licence status
│   ├── adr/                 architecture decision records
│   └── learn/               learning notes: the system-design idea behind each part
├── .github/
│   ├── workflows/           ci.yml (repo-lint, workspace, rust → ci), pr-title.yml
│   ├── ISSUE_TEMPLATE/      bug, feature and task forms
│   ├── PULL_REQUEST_TEMPLATE.md   includes "How it works" and "System design concepts"
│   ├── CODEOWNERS
│   └── dependabot.yml
├── Cargo.toml               Cargo workspace (resolver 3, edition 2024, shared lints)
├── rust-toolchain.toml      pinned Rust 1.100.0 with rustfmt and clippy
├── deny.toml                cargo-deny: licences, advisories, sources
├── package.json             root scripts, pinned pnpm via "packageManager"
├── pnpm-workspace.yaml      workspaces, version catalog, 14-day release-age guard
├── turbo.json               task graph and cache inputs/outputs
├── biome.json               lint and format rules
└── vitest.config.ts         runs every package's tests as one project set
```

Internal packages export TypeScript source (`"exports": { ".": "./src/index.ts" }`). The consumer compiles them (Vite for the web, Node 26 type stripping for the API), so libraries need no build step. See [learning note 0001](docs/learn/0001-monorepo-build-graph.md).

## Tech stack

Versions are pinned exactly, and only to releases at least 14 days old (pnpm enforces this with `minimumReleaseAge`).

| Layer | Technology | Version | Status |
| --- | --- | --- | --- |
| Runtime | Node.js | 26 (`.nvmrc`) | Built |
| Package manager | pnpm workspaces + catalog | 12.21.0 | Built |
| Task runner and cache | Turborepo | 2.11.11 | Built |
| Language | TypeScript, strict (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly`) | 7.0.2 | Built |
| Lint and format | Biome | 2.6.7 | Built |
| Unit tests and coverage | Vitest + v8 coverage, happy-dom for DOM code | 5.1.0, 21.0.4 | Built |
| Systems language | Rust, edition 2024, clippy pedantic, `unsafe` forbidden | 1.100.0 | Built |
| Dependency policy | cargo-deny (licences, advisories, sources) | v2 action | Built |
| Web UI | React + Vite, PWA | n/a | Planned (#22) |
| Board | chessground behind a `Board` contract | 10.5.0 | Decided (ADR 0004) |
| Desktop | Tauri 2 | n/a | Planned (#125) |
| Mobile | Capacitor | n/a | Planned (#280) |
| API | Fastify + zod + OpenAPI 3.1 | n/a | Decided (ADR 0006) |
| Internal RPC | gRPC with `tonic` | n/a | Decided (ADR 0006) |
| Database | Postgres | n/a | Planned (#13) |
| Position index | RocksDB (confirmed by [benchmark 0001](docs/benchmarks/0001-position-index-storage.md), ADR 0008) | n/a | Planned (#96) |
| Engine | Stockfish (WASM in browsers, native on desktop and mobile) | n/a | Planned (#82, #132, #284) |
| End-to-end tests | Playwright | n/a | Planned (#43) |
| Releases | Changesets | n/a | Planned (#49) |

## Build system

Turborepo runs each task across the workspace graph, in dependency order, in parallel where possible, and **caches** every result by a hash of its inputs.

```mermaid
flowchart LR
  subgraph deps [Workspace dependency graph]
    web["@kingside/web"] --> ui["@kingside/ui"]
    web --> review["@kingside/review"]
    web --> client["@kingside/api-client"]
    review --> engine["@kingside/engine"]
    review --> core["@kingside/chess-core"]
    engine --> core
    api["@kingside/api"] --> core
  end
```

| Task | Runs | Cached outputs | Notes |
| --- | --- | --- | --- |
| `typecheck` | `tsc -p tsconfig.json` in each package | none (pass/fail) | `dependsOn: ["^build"]` |
| `lint` | `biome check .` | none | Also run once at the root by `pnpm check` |
| `test` | `vitest run --coverage` | `coverage/**` | 80% thresholds by default |
| `build` | Package builds (apps only, later) | `dist/**` | Libraries have none |
| `dev` | Dev servers | not cached | `persistent: true` |

A change to `chess-core` invalidates `engine`, `review`, `web` and `api`, but not `ui` or `api-client`. A second run with no changes replays everything from cache ("FULL TURBO").

## CI/CD and branch protection

```mermaid
flowchart LR
  pr[Pull request] --> lint["repo-lint<br/>actionlint, markdownlint"]
  pr --> ws["workspace<br/>pnpm install --frozen-lockfile<br/>layout check, Biome,<br/>turbo lint typecheck test build"]
  pr --> rust["rust<br/>fmt, clippy -D warnings,<br/>test, cargo-deny"]
  pr --> prt["pr-title<br/>Conventional Commit"]
  lint & ws & rust --> ci{"ci<br/>all succeeded?"}
  ci --> gate{"Ruleset:<br/>ci + pr-title green,<br/>code-owner review"}
  prt --> gate
  gate --> merge[Squash merge to main]
```

`ci` is the only job the ruleset needs to know about: new jobs are added to its `needs:` list, so the ruleset never changes.

How the pipeline stays fast (see [learning note 0011](docs/learn/0011-ci-as-a-build-system.md)):

- **Turborepo cache between runs.** `.turbo/cache` is restored with `actions/cache` (key per commit, restore key by prefix). Only pushes to `main` save it, so pull requests, including forks, can read but never write it. No secret is needed; a Turborepo remote cache can replace it later without changing `turbo.json`.
- **Affected-only on pull requests.** `turbo run lint typecheck test build --affected` runs only changed packages and their dependents (the checkout uses `fetch-depth: 0` for the diff). `main` and the merge queue run everything.
- **Cargo.** `rust-cache` restores on every run and saves on `main` only.
- **Coverage.** Each package writes `coverage/` (text, HTML, lcov); the `workspace` job adds a table to the run summary and uploads the folders as the `coverage` artifact (14 days).
- **Supply chain.** Third-party actions are pinned to commit SHAs; Dependabot updates them weekly. Runs for the same ref cancel superseded ones, and `GITHUB_TOKEN` is read-only.

The **Protect main** ruleset:

| Rule | Setting |
| --- | --- |
| Changes to `main` | Pull request only; direct pushes are rejected (GH013) |
| Merge method | Squash only; the PR title becomes the commit message |
| History | Linear; no force pushes; branch cannot be deleted |
| Required checks | `ci` and `pr-title`, and the branch must be up to date |
| Reviews | One approval from a code owner, approval after the last push, stale approvals dismissed, all threads resolved |
| Bypass | Repository admins, only through a pull request (so a solo maintainer can merge their own PR) |

Repository settings: branches auto-delete after merge; secret scanning with push protection; Dependabot alerts, security updates and weekly GitHub Actions updates; private vulnerability reporting.

**Planned** pipelines: PR preview deploys for the web (#52), Playwright end-to-end tests (#71), CodeQL and dependency audits (#84), desktop build matrix and signing (#305, #183, #188), mobile builds with Fastlane (#306), and releases with Changesets (#93).

## Development workflow

```mermaid
flowchart LR
  issue["Pick an issue<br/>in the current milestone"] --> assign[Assign yourself]
  assign --> branch["Branch<br/>type/issue#-slug"]
  branch --> code["Code + tests<br/>pnpm check, turbo run lint typecheck test"]
  code --> prc["Open PR<br/>teaching template filled in"]
  prc --> checks[CI green]
  checks --> rev[Code-owner review]
  rev --> sq[Squash merge]
  sq --> closes["Closes #issue<br/>branch deleted"]
```

| Convention | Rule | Example |
| --- | --- | --- |
| Branch | `<type>/<issue#>-<slug>` | `feat/77-fen-parser` |
| Commit and PR title | [Conventional Commits](https://www.conventionalcommits.org/) | `feat(chess-core): parse FEN and X-FEN` |
| PR size | Under about 400 changed lines where possible | Split large work into sequential PRs |
| PR description | Summary, how it works, system design concepts, architecture, trade-offs, testing, try it yourself | See #336 |
| Labels | One `type:`, one or two `area:`, `priority:`, `size:` | `type: feature`, `area: chess-core`, `priority: p0`, `size: M` |
| Decisions | Changing an architectural decision means a new or amended ADR | `docs/adr/` |

## Getting started

Requirements: Node 26, pnpm 12, and for the Rust services, Rust via rustup (the version is pinned by `rust-toolchain.toml`).

```sh
npm i -g pnpm@12.21.0
git clone https://github.com/ice-009/kingside.git && cd kingside
pnpm install
```

| Command | What it does |
| --- | --- |
| `pnpm typecheck` | Typecheck every workspace (cached by Turborepo) |
| `pnpm lint` | Biome in every workspace |
| `pnpm check` | Biome on the whole repo, including root scripts |
| `pnpm lint:fix` / `pnpm format` | Apply Biome fixes / formatting |
| `pnpm test` | Vitest with coverage in every workspace |
| `pnpm vitest` | All test projects in one watch session |
| `pnpm check:workspaces` | Assert the planned workspace layout exists |
| `pnpm --filter @kingside/api start` | Run one workspace's script |
| `cargo fmt --all --check` | Rust formatting |
| `cargo clippy --workspace --all-targets -- -D warnings` | Rust lints |
| `cargo test --workspace` | Rust tests |
| `cargo deny check` | Rust dependency licences, advisories and sources |

### Running the position-index storage benchmark

Spike #92 compares storage engines for the position index. The harness is the `services/position-index/bench` crate; the results and the decision are in [`docs/benchmarks/0001-position-index-storage.md`](docs/benchmarks/0001-position-index-storage.md). Nothing is downloaded by `cargo test`; the data step below is manual.

```sh
# 1. Data: any Lichess standard dump (CC0). Put it outside the repo.
mkdir -p ~/Developer/kingside-data && cd ~/Developer/kingside-data
curl -O https://database.lichess.org/standard/lichess_db_standard_rated_2014-12.pgn.zst

# 2. Replay the first N games once; writes a sorted (position -> game ids) dataset
cargo run --release -p kingside-position-index-bench -- prepare \
  --pgn ~/Developer/kingside-data/lichess_db_standard_rated_2014-12.pgn.zst \
  --games 1000000 --out ~/Developer/kingside-data/positions.dat

# 3. Benchmark one engine (rocksdb | redb | fjall | sqlite | sortedfile)
cargo run --release -p kingside-position-index-bench -- bench \
  --engine redb --data ~/Developer/kingside-data/positions.dat --db ~/Developer/kingside-data/db-redb

# 4. Posting-list encodings (delta+varint vs roaring vs zstd vs Elias-Fano size)
cargo run --release -p kingside-position-index-bench -- encodings --data ~/Developer/kingside-data/positions.dat

# Self-check: every lookup equals a brute-force scan on 1,000 generated games
cargo run --release -p kingside-position-index-bench -- selfcheck
```

RocksDB compiles a C++ library, so it is behind a Cargo feature that CI does not build: add `--features rocksdb`. On macOS `bindgen` also needs libclang: `export DYLD_FALLBACK_LIBRARY_PATH=/Library/Developer/CommandLineTools/usr/lib` (Xcode command line tools) before the first build. Flags: `--encoding varint|roaring`, `--append-games N` (games held back and appended incrementally, default 10,000), `--cache-mb M` (default 1024), `--passes K` (warm passes, default 3), and `--max-ply P` on `prepare`.

## Roadmap

Seven milestones; M2 is the first public release. Counts are open issues on 2026-11-28; the dates are current targets and will be revisited when M0 ends.

| Milestone | Goal | Open issues | Target |
| --- | --- | --- | --- |
| [M0 · Groundwork](https://github.com/ice-009/kingside/milestone/1) | Monorepo, tooling, CI, chess-core, data licences, ADRs, app shells | 71 | 2026-12-18 |
| [M1 · Database core](https://github.com/ice-009/kingside/milestone/2) | Ingest, schema, name merging, header search, game viewer, OTB opening tree | 54 | 2027-02-05 |
| [M2 · Review MVP](https://github.com/ice-009/kingside/milestone/3) | Import, engine review, grades, report, retry, theory departure; **first public release** | 83 | 2027-03-12 |
| [M3 · Deep search](https://github.com/ice-009/kingside/milestone/4) | Position search at any ply, material, structure and pattern search, profiles, novelty finder, eval cache | 34 | 2027-04-23 |
| [M4 · Accounts & personal](https://github.com/ice-009/kingside/milestone/5) | Auth, sync, personal databases, annotation editor, repertoire, puzzles from mistakes | 46 | 2027-06-04 |
| [M5 · Prep & insights](https://github.com/ice-009/kingside/milestone/6) | Opponent prep, insights, model games, AI coach, paid tier | 28 | 2027-07-02 |
| [M6 · Apps & launch](https://github.com/ice-009/kingside/milestone/7) | Store releases, signing, auto-update, performance, launch | 7 | 2027-08-06 |

```mermaid
gantt
  title Kingside milestones (current targets)
  dateFormat YYYY-MM-DD
  axisFormat %b %Y
  section Foundation
  M0 Groundwork            :m0, 2026-11-28, 2026-12-18
  section Database
  M1 Database core         :m1, after m0, 2027-02-05
  section Review
  M2 Review MVP (public)  :crit, m2, after m1, 2027-03-12
  section Depth
  M3 Deep search           :m3, after m2, 2027-04-23
  M4 Accounts and personal :m4, after m3, 2027-06-04
  M5 Prep and insights     :m5, after m4, 2027-07-02
  section Launch
  M6 Apps and launch       :m6, after m5, 2027-08-06
```

The 29 epics, by area:

| Area | Epics |
| --- | --- |
| Foundation | #18 Monorepo, tooling and CI/CD · #21 Infrastructure and operations · #24 Security and privacy · #27 Data licensing and compliance |
| Chess and UI | #56 chess-core library · #60 Design system and shared UI · #65 Board, game viewer and analysis board |
| Database | #1 Ingest pipeline · #2 Position index service · #3 Game search · #4 Opening tree · #5 Players and events · #6 Shared eval cache and tablebases |
| Review | #54 Engine package · #58 Game import · #62 Review analysis pipeline · #66 Review report and UX · #70 Database-powered review · #74 Insights and training |
| Users | #53 API platform · #57 Accounts and sync · #61 Personal databases and annotations · #64 Repertoire and training · #68 Opponent preparation · #72 Billing and plans |
| Apps | #7 Web app and PWA · #8 Desktop app (Tauri) · #9 Mobile apps (Capacitor) · #10 Cross-platform release and distribution |

## Architecture decisions

Decisions are recorded as ADRs in [`docs/adr/`](docs/adr/0001-record-architecture-decisions.md). New ADRs are proposed in a pull request and merged as Accepted.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](docs/adr/0001-record-architecture-decisions.md) | Record architecture decisions as ADRs | Accepted |
| [0002](docs/adr/0002-monorepo-and-stack.md) | Monorepo (pnpm + Turborepo) and the technology stack | Accepted |
| [0003](docs/adr/0003-license-agpl.md) | AGPL-3.0, and only AGPL-compatible dependencies | Accepted |
| [0004](docs/adr/0004-board-renderer.md) | Board renderer: chessground behind a Kingside-owned `Board` contract, with our own accessibility layer | Accepted |
| [0005](docs/adr/0005-app-store-distribution.md) | App Store distribution: an App Store exception for our own code, DCO for contributors, Stockfish shipped as Lichess does, legal sign-off before submission | Accepted |
| [0006](docs/adr/0006-api-style.md) | API: REST + OpenAPI generated from zod, `/v1`, RFC 9457 errors, cursor pagination, idempotency keys, gRPC internally | Accepted |
| [0007](docs/adr/0007-hosting-topology.md) | Hosting: one Hetzner AX42 behind Cloudflare, WAL backups to another datacentre, RPO 5 min, RTO about 4 h | Accepted |
| [0008](docs/adr/0008-position-index-storage-engine.md) | Position index: RocksDB with delta+varint posting lists and a merge operator (measured in [benchmark 0001](docs/benchmarks/0001-position-index-storage.md)) | Accepted |
| [0009](docs/adr/0009-one-chess-spec-two-implementations.md) | Chess rules: chess-core (TS) in clients, shakmaty behind `kingside-chess` in Rust services, one spec in `test-vectors/` | Proposed |

## Data sources and licensing

Kingside is public, so every data source's licence matters. Nothing is ingested until it is marked allowed in [DATA_SOURCES](docs/DATA_SOURCES.md).

| Source | Licence or terms | Use | Status |
| --- | --- | --- | --- |
| Lichess database dumps | CC0 | Aggregate opening trees by rating band and speed | Planned (M1) |
| Lichess broadcasts | Terms under review (#245) | Elite OTB games for game-level search | Review pending |
| FIDE rating lists | Public data, redistribution terms under review (#254) | Player identity and rating history | Review pending |
| chess.com Public API | Per user, rate limited (#249) | Importing a user's own games | Planned (M2) |
| Lichess tablebase API | Public API | Endgames with seven or fewer pieces | Planned (M3) |
| User uploads | Owned by the uploader | Private personal databases | Planned (M4) |
| TWIC | Publisher's copyright | OTB archive | **Do not ingest** until written permission (#240) |

Code licence: [AGPL-3.0](LICENSE). Bundled GPL-3.0 components (Stockfish, chessground, shakmaty) are compatible through GPLv3 section 13. Dependencies are checked automatically for Rust (cargo-deny) and will be for npm (#80).

## Security and privacy

- Personal databases, annotations, repertoires and reviews are private by default.
- Secrets live in environment variables and a secret manager, never in the repository; GitHub push protection blocks committed secrets.
- Imports respect third-party rate limits and terms, identify the client and cache responses.
- Planned hardening: threat model (#202), rate limits and quotas (#90), upload validation (#210), CSP and security headers (#215), data export and account deletion for GDPR and India's DPDP Act (#152), pre-launch security assessment (#223).
- Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Learning path

Each note explains one system-design idea and points to the exact files that use it. Suggested order:

| # | Note | Idea |
| --- | --- | --- |
| 0001 | [Monorepos, build graphs and caching](docs/learn/0001-monorepo-build-graph.md) | DAG scheduling, content-addressed caching, single source of truth |
| 0002 | [Static analysis and fast feedback](docs/learn/0002-static-analysis-and-fast-feedback.md) | Lint vs typecheck vs tests, the test pyramid |
| 0003 | [Polyglot monorepos](docs/learn/0003-polyglot-monorepos.md) | Why the index is Rust, two build systems in one repo, policy as code |
| 0004 | [Rendering architecture for interactive UIs](docs/learn/0004-ui-rendering-architecture.md) | DOM vs SVG vs Canvas, the 16 ms frame budget, compositor-only transforms |
| 0005 | [Software licensing as an architecture constraint](docs/learn/0005-software-licensing-as-architecture.md) | Copyleft, distribution vs network use, licence exceptions |
| 0006 | [API contracts, caching, pagination and idempotency](docs/learn/0006-api-design.md) | Contracts, HTTP caching, cursor pagination, idempotency |
| 0007 | [Capacity planning, SPOFs and cost as a constraint](docs/learn/0007-capacity-planning.md) | Back-of-envelope sizing, SPOF, RPO and RTO, scaling up vs out |

Concepts coming next with the code: Zobrist hashing and collision probability (#117), bitboards and perft (#73, #143), posting lists and compression (#96), idempotent job pipelines (#16), backpressure in streaming parsers (#106), offline-first sync and conflict resolution (#158), spaced repetition with FSRS (#238).

## Documentation

- [Roadmap](docs/ROADMAP.md)
- [Architecture](docs/ARCHITECTURE.md) and [decision records](docs/adr/0001-record-architecture-decisions.md)
- [Data sources and licences](docs/DATA_SOURCES.md)
- [Learning notes](docs/learn/README.md)
- [Contributing](CONTRIBUTING.md), [Code of Conduct](CODE_OF_CONDUCT.md), [Security](SECURITY.md), [Support](SUPPORT.md)

## License

[AGPL-3.0](LICENSE), with the [Kingside App Store Exception](LICENSE-EXCEPTIONS) for code whose copyright the Kingside contributors hold. If you run a modified version as a network service, you must offer its source to its users. Third-party components (Stockfish, chessground, shakmaty) keep their own licences; see [ADR 0005](docs/adr/0005-app-store-distribution.md).
