# 3. License under AGPL-3.0

- Status: Accepted
- Date: 2026-11-28

## Context

Kingside is a public product built on GPL-licensed chess components (Stockfish, shakmaty, chessground). We want the project to stay open, including when run as a network service.

## Decision

Kingside is licensed under AGPL-3.0. Anyone running a modified version as a network service must offer its source to users.

Dependency licence policy: every dependency must have a licence compatible with AGPL-3.0. Permissive licences (MIT, BSD, Apache-2.0, ISC, MPL-2.0) and GPL-3.0 or AGPL-3.0 are acceptable. Licences incompatible with AGPL-3.0 (for example GPL-2.0-only, proprietary, or source-available licences with usage restrictions) are not allowed.

Known dependencies: chessground (GPL-3.0), shakmaty (GPL-3.0) and Stockfish (GPL-3.0) are compatible.

## Consequences

- Proprietary closed-source forks of the service are not possible, which is intended.
- Contributions are accepted under AGPL-3.0.
- Dependencies are checked for licence compatibility when they are added, and later in CI.
