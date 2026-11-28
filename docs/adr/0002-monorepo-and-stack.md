# 2. Monorepo and technology stack

- Status: Accepted
- Date: 2026-11-28

## Context

We ship web, desktop and mobile clients that share most UI and chess logic, plus a backend and a high-performance position index.

## Decision

- One repository using pnpm workspaces and Turborepo.
- Clients: React and TypeScript with Vite as a single shared app. Desktop uses Tauri 2; mobile uses Capacitor.
- API: TypeScript on Node.
- Position service: Rust with RocksDB.
- Metadata: Postgres. Name search: Meilisearch or Postgres trigram.
- Tooling: TypeScript strict, Biome, Vitest, Playwright, cargo clippy and rustfmt, Changesets, Conventional Commits, GitHub Actions.

## Consequences

- Code is shared across platforms, and changes are atomic across packages.
- Contributors need both Node and Rust toolchains for full-stack work.
- Tauri and Capacitor give native engine and storage access without separate codebases.
