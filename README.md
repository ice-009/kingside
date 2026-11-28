# Kingside

[![CI](https://github.com/ice-009/kingside/actions/workflows/ci.yml/badge.svg)](https://github.com/ice-009/kingside/actions/workflows/ci.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)

A chess database and game-review platform for web, desktop and mobile.

- **Database**: millions of over-the-board games, an opening tree, search by position, material, pawn structure and pattern, player profiles, opponent preparation, and personal annotated databases.
- **Review**: import your chess.com or Lichess games and get an engine review that also knows master practice: where you left theory, what the masters played, and model games for your structure.

> Project status: M0 (groundwork). Nothing is released yet; the monorepo skeleton exists and the first packages are being built. See the [roadmap](docs/ROADMAP.md) and the [issues](https://github.com/ice-009/kingside/issues).

## Planned features

- Game store with PGN import, deduplication and player-name merging by FIDE ID
- Opening tree with win/draw/loss statistics and filters
- Search by header, exact position at any ply, material, pawn structure and pattern
- Player profiles, opponent preparation and a novelty finder
- Game review with graded moves, accuracy, key moments and explanations
- Personal databases with annotations, repertoire builder and spaced-repetition drills

## Platforms

- Web (installable PWA)
- Desktop: macOS, Windows, Linux (Tauri)
- Mobile: iOS and Android (Capacitor)

## Repository layout

```text
apps/
  web/          React + Vite web app (PWA)            @kingside/web
  api/          Node HTTP API (Fastify)               @kingside/api
  desktop/      Tauri 2 desktop shell                 @kingside/desktop
  mobile/       Capacitor iOS and Android shell       @kingside/mobile
packages/
  chess-core/   rules, FEN/PGN, hashing, encoding     @kingside/chess-core
  engine/       UCI engine interface, Stockfish       @kingside/engine
  review/       game review pipeline                  @kingside/review
  ui/           design tokens and React components    @kingside/ui
  api-client/   typed API client                      @kingside/api-client
  tsconfig/     shared TypeScript presets             @kingside/tsconfig
services/       Rust services (position index, ingest), added in M0
scripts/        repo maintenance scripts
docs/           roadmap, architecture, ADRs, learning notes
```

## Quick start

Requires Node 26 and pnpm 12 (`npm i -g pnpm@12.21.0`).

```sh
pnpm install
pnpm typecheck   # every workspace, cached by Turborepo
```

## Documentation

- [Roadmap](docs/ROADMAP.md)
- [Architecture](docs/ARCHITECTURE.md) and [decision records](docs/adr/0001-record-architecture-decisions.md)
- [Data sources and licences](docs/DATA_SOURCES.md)
- [Learning notes](docs/learn/README.md): the system-design ideas behind each part of the codebase
- [Contributing](CONTRIBUTING.md), [Code of Conduct](CODE_OF_CONDUCT.md), [Security](SECURITY.md), [Support](SUPPORT.md)

## License

[AGPL-3.0](LICENSE). If you run a modified version as a network service, you must offer its source to its users.
