# Roadmap

Kingside is built in seven milestones. Each has a goal and exit criteria; issues are tracked per [milestone](https://github.com/ice-009/kingside/milestones). Dates are deliberately omitted until M0 is complete. M2 is the first public release.

## M0 · Groundwork

**Goal**: a working monorepo, tooling and CI, with the legal and architectural foundations settled.

Exit criteria:

- pnpm and Turborepo monorepo with web, desktop and mobile app shells that build
- CI runs lint, typecheck, test and build for TypeScript and Rust
- `chess-core` provides board, move generation and PGN parsing with tests
- Data-source licences reviewed and recorded; ADRs written

## M1 · Database core

**Goal**: ingest and browse a large OTB game database.

Exit criteria:

- PGN ingest with deduplication and player-name merging
- Postgres schema and header search
- Game viewer and an opening tree for OTB games

## M2 · Review MVP

**Goal**: review your own games. This is the first public release.

Exit criteria:

- Import by username, PGN paste or game link
- Engine review with move grades and a game report
- Retry-the-mistake and theory departure from the opening tree
- Web app deployed publicly

## M3 · Deep search

**Goal**: search by what is on the board.

Exit criteria:

- Position search at any ply
- Material, pawn-structure and pattern search
- Player profiles, novelty finder and shared eval cache

## M4 · Accounts and personal

**Goal**: personal data that follows the user.

Exit criteria:

- Authentication and cross-device sync
- Personal databases and annotation editor
- Repertoire builder and puzzles generated from mistakes

## M5 · Prep and insights

**Goal**: preparation and coaching features.

Exit criteria:

- Opponent preparation
- Cross-game insights and model games
- Optional AI coach summary and a paid tier

## M6 · Apps and launch

**Goal**: ship on every platform.

Exit criteria:

- Store releases for desktop and mobile with signing and auto-update
- Performance targets met
- Public launch
