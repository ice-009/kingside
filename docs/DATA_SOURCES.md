# Data sources

Kingside is a public product, so the licence of every data source matters. Nothing is ingested until its row below is marked allowed.

| Source | Licence / terms | Use | Status |
| --- | --- | --- | --- |
| Lichess database dumps | CC0 | Aggregate opening trees by rating band and speed; online games are not searchable per game | Planned (M1) |
| Lichess broadcasts | Check terms of the broadcast data | Elite over-the-board games for game-level search | Terms review pending |
| FIDE rating lists | Public FIDE data; confirm redistribution terms | Player identity (FIDE ID) and rating history | Review pending |
| chess.com PubAPI | Public API, per-user, rate limited | Import a user's own games for review | Planned (M2) |
| Lichess tablebase API | Public API | Syzygy tablebase lookups up to 7 men (or self-host 6-man) | Planned (M3) |
| User uploads | Owned by the uploader | Personal databases; private to the user | Planned (M4) |
| TWIC | Copyright of the publisher | Over-the-board game archive | Permission pending: do not ingest |

## Notes

- Game annotations are copyrighted. Do not ingest annotated PGN without a licence.
- The EU sui-generis database right may apply to compiled databases. Obtain legal review before any paid launch.
- Respect rate limits and terms of every API. Cache responses and identify the client.
