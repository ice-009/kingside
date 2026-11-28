# 0007 · Capacity planning, SPOFs and cost as a constraint

## The idea

Before choosing servers, work out **how big the problem is**. Capacity planning is back-of-envelope arithmetic that turns "10 million games" into "about 170 GB of disk and 64 GB of RAM". It does not have to be exact. It has to be right within a factor of two or three, and it has to show its assumptions so that someone can correct them. See [ADR 0007](../adr/0007-hosting-topology.md).

### Back-of-envelope method

1. Write the unit count (games, requests per second, users).
2. Multiply by the size of one unit (bytes per game, bytes per index entry).
3. Apply an overhead factor (indexes, replication, space amplification).
4. Round, and attach an error range.
5. Find the number that dominates and measure *that one* for real.

Kingside example: 10M games x 80 plies = 800M position entries; x 35% distinct = 280M keys; x 34 B = about 9.5 GB. The Lichess aggregates were the biggest uncertainty (50 to 350 GB), so the ADR makes measuring them a gate before buying hardware.

Useful reference numbers: a random NVMe read is about 100 microseconds, RAM about 100 nanoseconds, a network round trip within a region about 1 ms, India to Europe about 150 ms. ([Latency numbers every programmer should know](https://gist.github.com/jboner/2841832).)

### Vertical vs horizontal scaling

**Vertical**: a bigger machine. Simple (no distribution, no consistency problems), but has a ceiling and needs downtime to resize. **Horizontal**: more machines. No ceiling in principle, but you now have partitioning, replication, and partial failure. The rule of thumb: scale vertically until it hurts, because one big box is far simpler than a fleet. Kingside's evolution path is exactly this: bigger box, then split roles (ingest vs serving), then replicas, and only then shard the index by hash.

### SPOF, RTO and RPO

A **single point of failure** is a component whose failure takes the system down. One server is a SPOF, but that can be a reasonable choice if you know what the failure costs and have practised the recovery.

- **RPO** (recovery point objective): how much data you can afford to lose, measured in time. Postgres WAL archiving every 5 minutes gives RPO of 5 minutes.
- **RTO** (recovery time objective): how long you can be down. Reprovision, restore and warm up gives about 4 hours.
- Both are **targets you test**, not facts. A restore drill is how you find out the real number.
- A derived store (the position index) needs no RPO in the usual sense: it can be rebuilt from the source of truth, so you pay in time, not data.

Availability maths: 99.5% a month allows 0.5% x 730 h = 3.65 h of downtime. 99.9% allows 44 minutes. Each extra nine usually costs a redundant component.

### CDN edge caching

A CDN keeps copies of responses in many cities. A hit never reaches your server, so cache hit rate is a capacity multiplier: at a 95% hit rate your origin sees 5% of the traffic, which is the same as a 20x larger server. It also turns an origin outage into "stale data": `stale-if-error` lets the edge keep serving old copies. That only works if the responses are cacheable by design (see [0006](0006-api-design.md)).

### Cost as an architecture constraint

Price is a design input, not a finance detail. Cloud providers bill by metered resource: RAM, egress, requests. A workload that is heavy in RAM and disk but light in requests (like a chess index) is the worst fit for those meters and the best fit for a flat-price rented server. For Kingside the same capacity costs about EUR 99 on a dedicated server vs about $500 on AWS vs up to about $1,275 on a PaaS. What you pay extra for there (autoscaling, managed failover) is a thing you do not need at launch. When that stops being true, you move, which is why backups are in standard formats.

## How Kingside uses it

| Idea | Where |
| --- | --- |
| Back-of-envelope sizing | the sizing section of ADR 0007 |
| Vertical first | start on AX42, grow to AX102, then split roles |
| SPOF with a plan | WAL to a Storage Box, weekly checkpoints, monthly restore drill |
| RTO and RPO | 4 h and 5 min targets, with the arithmetic shown |
| CDN edge cache | static site plus cached public `GET`s absorb most traffic |
| Cost constraint | about EUR 117 per month launch bill drives the choice |

## Try it

Pick your own side project and size it: users, rows, bytes per row, overhead. Then price it on two providers. Which line item dominates, and what would you measure first?

## Further reading

- [Latency numbers every programmer should know](https://gist.github.com/jboner/2841832)
- [Google SRE book: embracing risk (error budgets)](https://sre.google/sre-book/embracing-risk/)
- [PostgreSQL: continuous archiving and PITR](https://www.postgresql.org/docs/current/continuous-archiving.html)
- [RocksDB: checkpoints](https://github.com/facebook/rocksdb/wiki/Checkpoints)
