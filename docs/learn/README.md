# Learning notes

Kingside is built in the open as a way to learn system design on a real product. Each note explains one idea, shows exactly where Kingside uses it, and points to further reading. Pull requests that introduce a new idea add a note here.

| # | Note | Introduced in |
| --- | --- | --- |
| 0001 | [Monorepos, build graphs and caching](0001-monorepo-build-graph.md) | #30, #34 |
| 0002 | [Static analysis, formatting and fast feedback loops](0002-static-analysis-and-fast-feedback.md) | #37, #40 |
| 0003 | [Polyglot monorepos, Cargo workspaces and policy as code](0003-polyglot-monorepos.md) | #45, #67 |
| 0004 | [Rendering architecture for interactive UIs](0004-ui-rendering-architecture.md) | #220 |
| 0005 | [Software licensing as an architecture constraint](0005-software-licensing-as-architecture.md) | #312 |
| 0006 | [API contracts, caching, pagination and idempotency](0006-api-design.md) | #75 |
| 0007 | [Capacity planning, SPOFs and cost as a constraint](0007-capacity-planning.md) | #133 |
| 0008 | [Board representations: mailbox, 0x88 and bitboards](0008-board-representations.md) | #69, #77 |
| 0009 | [LSM trees vs B-trees, posting-list encodings and honest benchmarking](0009-storage-engines-and-benchmarking.md) | #92 |
| 0010 | [Single-page apps: routing, code splitting and cross-origin isolation](0010-single-page-app-architecture.md) | #22 |
| 0011 | [CI as a distributed build system](0011-ci-as-a-build-system.md) | #63 |
| 0012 | [Move generation, pins and perft](0012-move-generation.md) | #73, #143 |
| 0013 | [Hashing for identity: Zobrist keys, XOR algebra and the birthday bound](0013-hashing-for-identity.md) | #117, #370 |
| 0014 | [Design systems as an API: tokens, themes and contrast](0014-design-tokens-and-contrast.md) | #160 |
| 0015 | [Anatomy of a production HTTP service: config, logging, shutdown and errors](0015-anatomy-of-a-production-http-service.md) | #79 |
| 0016 | [Parsing and serialising a human notation: SAN, LAN and UCI](0016-parsing-and-serialising-notation.md) | #81 |
| 0017 | [Persistent (immutable) data structures: structural sharing, stable ids and op logs](0017-persistent-data-structures.md) | #85 |
| 0018 | [Parsing messy real-world input: lexer vs parser, recursive descent, error recovery, fuzzing](0018-parsing-messy-real-world-input.md) | #89, #95 |
| 0019 | [Responsive layout architecture: one React tree, three navigation shapes](0019-responsive-layout-architecture.md) | #195 |
| 0020 | [Reproducible development environments: containers, parity, volumes, health checks, digests](0020-reproducible-development-environments.md) | #99 |
| 0021 | [Wrapping an imperative library in a declarative framework: refs, effects and the adapter boundary](0021-wrapping-an-imperative-library.md) | #224 |
| 0022 | [Talking to a process over a text protocol: UCI, streaming and cancellation](0022-talking-to-a-process-over-a-text-protocol.md) | #78 |
| 0023 | [End-to-end testing: what only a real browser catches, and keeping it from flaking](0023-end-to-end-testing.md) | #43, #71 |
| 0028 | [Dependency licences as a legal graph, enforced as code: SPDX expressions, default deny, exceptions](0028-dependency-licences-as-policy-as-code.md) | #80 |
