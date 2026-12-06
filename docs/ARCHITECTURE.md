# Architecture

This document describes the target architecture. The monorepo, tooling and CI exist; the components below are not implemented yet. The [README](../README.md#system-architecture) has the diagrams and marks each part as built, proposed or planned; see also the [roadmap](ROADMAP.md) and [ADR 0002](adr/0002-monorepo-and-stack.md).

## Overview

```text
Clients (React + TypeScript, Vite, shared app)
  web (PWA) | desktop (Tauri 2) | mobile (Capacitor)
        |
        v  HTTPS
API (TypeScript, Node): auth, users, personal DBs, imports, billing
   |            |                       |
   v            v                       v
Postgres   Meilisearch /         Position service (Rust + RocksDB)
metadata   trigram (names)       opening tree, position / material /
                                 structure / pattern search
                                        ^
Ingest workers: parse -> dedupe -> normalise names -> encode -> index
Eval cache: position hash -> eval, depth, PV
```

## Components

- **Clients**: one React app, packaged three ways. The engine and storage differ per platform (see the matrix below).
- **API**: authentication, users, personal databases, imports from chess.com and Lichess, and billing.
- **Postgres**: game metadata, players, events, users, annotations and repertoires.
- **Name search**: Meilisearch or Postgres trigram for players and events.
- **Position service**: Rust service over RocksDB for the opening tree and position, material, structure and pattern search.
- **Ingest workers**: turn PGN into indexed games.
- **Eval cache**: shared engine evaluations keyed by position hash.

## Data flow

### Ingest

1. Read PGN from a source allowed in [DATA_SOURCES](DATA_SOURCES.md).
2. Parse and validate; skip or report illegal games.
3. Deduplicate games.
4. Normalise player names and merge by FIDE ID.
5. Encode moves and write metadata to Postgres.
6. Update position index and name search.

### Review

1. User supplies a username, PGN or game link; the API fetches and parses the game.
2. The client runs Stockfish (WASM in the browser, native on desktop and mobile): a quick pass, a deep pass, and a 2-line pass for only moves.
3. Moves are graded from win-probability loss using a Lichess-style curve.
4. The client queries the opening tree for book moves and theory departure, and detectors explain mistakes.
5. The report is assembled: accuracy, estimated rating, per-phase accuracy, eval graph, key moments and clock usage.

## Storage layout

- **Postgres**: relational data for games, players, events, users and annotations.
- **RocksDB**: position index and opening-tree aggregates.
- **Client**: IndexedDB in the browser, SQLite on desktop, cache on mobile.
- **Game encoding**: about one byte per move, as the index into the legal move list.

## Position index design

Each position gets a 64-bit Zobrist hash. For every hash we store a compressed posting list of game IDs in RocksDB, in the style of [lila-openingexplorer](https://github.com/lichess-org/lila-openingexplorer).

The opening tree is pre-aggregated for positions with at least N games and computed on demand below that. Online (Lichess) games are stored as aggregate trees only (rating band by speed); game-level search is limited to over-the-board games.

## Search prefilter design

Material and pattern queries first use a per-game material signature and pawn-structure hash as a prefilter. Surviving candidates are replayed with a bitboard move generator to verify the exact condition.

## Client platform matrix

| Platform | Shell | Engine | Storage | Offline |
| --- | --- | --- | --- | --- |
| Web | PWA | Stockfish WASM in workers | IndexedDB | Partial (cached app and local data) |
| Desktop | Tauri 2 | Native Stockfish sidecar | Local SQLite | Yes |
| Mobile | Capacitor (iOS and Android) | Native Stockfish | SQLite / cache | Yes |

Desktop also provides a `.pgn` file association and auto-update.

The shared React app never imports Tauri or Capacitor. It asks `usePlatform()` from `packages/platform` for ports (key-value storage, engine host, files, notifications, share, deep links, haptics, updater), and each app passes its adapter to `<PlatformProvider>` at its root: `createWebPlatform()`, `createDesktopPlatform(tauriBridge)` or `createMobilePlatform(capacitorPlugins)`. A lint rule in `biome.json` keeps `@tauri-apps/*` and `@capacitor/*` inside `apps/desktop` and `apps/mobile`, and one contract test suite runs against every adapter. See [learning note 0030](learn/0030-ports-and-adapters.md).

```mermaid
flowchart TB
  app["shared React app<br/>(routes, review, board)"] -- "usePlatform()" --> ports["packages/platform ports<br/>KeyValueStore, EngineHost, FileAccess, ..."]
  ports --> web["createWebPlatform<br/>localStorage, file input, Web Share"]
  ports --> desk["createDesktopPlatform<br/>DESKTOP_COMMANDS over Tauri IPC"]
  ports --> mob["createMobilePlatform<br/>Capacitor plugins"]
  desk -. "bridge passed in by" .- dshell["apps/desktop (#125)"]
  mob -. "plugins passed in by" .- mshell["apps/mobile (#280)"]
```

## Security and privacy

- Personal databases and annotations are private to the user by default.
- Secrets live in environment variables, never in the repository.
- Respect third-party API rate limits and terms; imports are per user.
- Report vulnerabilities per [SECURITY.md](../SECURITY.md).
- Hosting is a single dedicated server (Postgres, RocksDB and workers), with the web frontend on Vercel or behind a CDN.
