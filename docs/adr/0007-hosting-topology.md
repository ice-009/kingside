# 7. Hosting and deployment topology

- Status: Proposed
- Date: 2026-11-28

Closes issue #133. Prices were checked on **2026-11-28** from the linked vendor pages; they change, and EUR and USD figures are shown as quoted, not converted. Anything marked **(estimate)** is my arithmetic or assumption, not a vendor number.

## Context

What has to run, from [ARCHITECTURE](../ARCHITECTURE.md):

- **Position index**: Rust service over RocksDB. It needs fast local NVMe (random reads and compaction writes) and enough RAM to keep the hot part of the index in the OS page cache and RocksDB block cache.
- **Postgres**: game metadata, players, users, annotations.
- **Background ingest workers**: parse PGN, dedupe, encode, index. Bursty and CPU heavy.
- **API** (Node) and name search (Postgres trigram first, Meilisearch later).
- **Web static assets**: a PWA that belongs on a CDN.
- **Data**: about 10M over-the-board (OTB) games with game-level search, plus Lichess aggregate opening trees (CC0, see [DATA_SOURCES](../DATA_SOURCES.md)).
- **Budget**: personal-funded at the start, so a fixed, predictable monthly bill matters more than elasticity.
- **Audience**: India, EU and US. Public pages should be CDN-cacheable ([ADR 0006](0006-api-style.md) is proposed separately and makes the same assumption).

### Sizing: back-of-envelope arithmetic (all estimates)

Assumptions: 10M OTB games, 40 moves each = 80 plies on average; about 1 byte per move for stored games (from ARCHITECTURE).

**Games in Postgres.**

- Moves: 10M x 80 B = 0.8 GB.
- Metadata (names as IDs, event, date, result, ECO, ratings, row overhead): about 300 B per game, so 10M x 300 B = 3 GB.
- Indexes (date, players, ECO) roughly 2x the table: +6 GB. Total about **10 GB**; I round to 15 GB for bloat and the players, events and users tables.

**OTB position index (RocksDB).**

- Position occurrences: 10M x 80 = **800M**.
- Distinct positions: openings repeat heavily, so assume 35%: 800M x 0.35 = **280M** keys.
- Per key: 8 B Zobrist hash + about 16 B header and counts + about 10 B RocksDB entry overhead = 34 B, so 280M x 34 B = 9.5 GB.
- Posting lists: 800M entries x about 3 B (delta-encoded, compressed game IDs) = 2.4 GB.
- Subtotal 12 GB. Leveled compaction costs about 1.5x space amplification: **about 18 GB**. Round to 25 GB.
- Scaling check, because issue #133 mentions 50 to 200M games: 100M games is 10x, so about 180 to 250 GB. Still fits a 2 TB NVMe.

**Lichess aggregate trees.** The real number depends on the pruning rule (the lila-openingexplorer style tree keeps only positions above a minimum count), which we have not chosen. Assume 300M retained positions x about 150 B (key plus counts for rating band x speed buckets) = 45 GB; x 1.5 space amplification = **about 70 GB**. This is the least certain number. I treat 5x as the plausible error range, so the worst case is **about 350 GB**. Measure it on a one-month dump before committing to Lichess ingest.

**Other.**

- Eval cache: 50M positions x 40 B = 2 GB.
- Raw PGN archive (for rebuilds): 10M x about 1 KB = 10 GB, about 3 GB compressed.
- Local WAL, checkpoints and temp space for compaction (needs about 2x of the largest level during bulk loads): 50 GB.

| Item | Nominal | Worst case |
| --- | --- | --- |
| Postgres | 15 GB | 30 GB |
| OTB index | 25 GB | 60 GB |
| Lichess aggregates | 70 GB | 350 GB |
| Eval cache | 2 GB | 10 GB |
| PGN archive | 10 GB | 15 GB |
| WAL, checkpoints, compaction scratch | 50 GB | 150 GB |
| **Total** | **about 170 GB** | **about 615 GB** |

With RAID 1 on two 512 GB drives (about 512 GB usable) the nominal case fits with 3x headroom, but the worst case does not. Two 1.92 TB drives in RAID 1 (about 1.9 TB usable) fit everything with 3x headroom even in the worst case.

**RAM.** Postgres `shared_buffers` about 12 to 16 GB; Meilisearch or trigram caches a few GB; Node API and workers about 4 to 8 GB; that leaves 32 to 40 GB of a 64 GB machine for RocksDB block cache plus OS page cache. The hot set is the top of the opening tree (shallow, very frequently read; low single-digit GB) plus recently queried positions; the rest is cold and served from NVMe at about 100 microseconds per random read. So **64 GB works at launch and 128 GB is comfortable**.

**CPU and network.**

- Serving: opening-tree lookups are a few RocksDB point reads, so one core handles thousands per second (estimate). With a CDN absorbing public reads, 8 cores are plenty.
- Ingest: if parse plus encode plus index runs at about 2,000 games per second per core (estimate), 10M games take 5,000 s, about 1.4 hours on one core. A full rebuild is therefore an afternoon, not a week.
- Egress: 1M page views per month x about 20 KB of JSON = 20 GB per month, which is tiny, and the CDN absorbs most of it. The SPA bundle is the larger term: 1M visits x about 1.5 MB, but only on cache misses and first visits. Hetzner dedicated servers have unlimited traffic on 1 Gbit/s, so egress is not a cost driver there.

## Options considered

Monthly figures are for a roughly equivalent box: 8 vCPU or 8 cores, 64 GB RAM, 300 GB of fast disk, plus Postgres on the same machine unless noted.

| Option | Monthly cost | What you get | Main problems |
| --- | --- | --- | --- |
| **A. Hetzner dedicated AX42** + CDN | **EUR 99** + EUR 49 one-time setup | 8-core Ryzen 7 PRO 8700GE, 64 GB DDR5 ECC, 2 x 512 GB NVMe, unlimited traffic ([AX42 page](https://www.hetzner.com/dedicated-rootserver/ax42/), [AX matrix](https://www.hetzner.com/dedicated-rootserver/matrix-ax/)) | Single point of failure; manual provisioning; dedicated servers only in Germany and Finland |
| A'. Hetzner **AX102** (growth step) | EUR 259 + EUR 129 setup | 16-core Ryzen 9 7950X3D, 128 GB DDR5 ECC, 2 x 1.92 TB NVMe ([AX102 page](https://www.hetzner.com/dedicated-rootserver/ax102/)) | Same SPOF; more than we need on day one |
| **B. AWS / GCP**, one storage-optimised instance | AWS i4i.2xlarge (8 vCPU, 64 GiB, 1,875 GiB NVMe instance store): $0.686/h x 730 h = **about $501** on demand; $0.445/h = about $325 on a 1-year reservation ([Vantage](https://instances.vantage.sh/aws/ec2/i4i.2xlarge?region=us-east-1)) | Mature ops, managed services, regions near India | 3 to 5x the price for similar hardware; instance store is ephemeral (lost on stop); egress is billed per GB (about $0.09 per GB list price, not re-checked); Postgres on EBS or RDS costs extra |
| **C. PaaS**: Fly.io | performance-2x (2 vCPU, 4 GB) $66 + 60 GB extra RAM x $6 = $426; 300 GB volume x $0.15 = $45; about **$471** before managed Postgres ([Fly pricing](https://docs.fly.io/about/pricing)) | Simple deploys, multi-region possible | Only 2 vCPU for that price; RAM is metered at $6 per GB; volumes are bound to one host; egress $0.02 to $0.12 per GB |
| C'. PaaS: Railway | 64 GB x $10 + 8 vCPU x $20 + 300 GB x $0.15 = $640 + $160 + $45 = **about $845**, plus $20 plan fee; volumes up to 1,000 GB on Pro ([Railway pricing](https://railway.com/pricing)) | Very simple | RAM-priced model is hostile to a RAM-hungry index |
| C''. PaaS: Render | 8 CPU / 64 GB web service $1,000 + 300 GB disk x $0.25 = $75, plus managed Postgres 4 CPU / 16 GB $200 = **about $1,275** ([Render pricing](https://render.com/pricing)) | Managed Postgres, easy deploys | Roughly 13x option A |
| **D. Vercel for the web frontend** | Hobby $0 with 100 GB transfer; Pro $20/month with 1 TB and $0.15 per GB beyond ([Vercel pricing](https://vercel.com/pricing)) | Great DX and preview deploys for the static SPA | Not a place to run the index or Postgres; Hobby is positioned for non-commercial use (check terms); per-seat Pro pricing |
| **E. Cloudflare CDN and Pages** in front of A | Free plan $0, Pro $20 to $25/month ([Cloudflare plans](https://www.cloudflare.com/plans/)); I did not confirm the bandwidth terms on that page, so treat "no per-GB charge on Free" as to be verified | Global edge, caching rules, `stale-if-error`, free DNS and TLS | Another vendor in the path; cache rules need care |

Reading the table: the workload is **RAM-heavy and disk-heavy but not request-heavy**, and that is the worst case for metered clouds (they bill RAM and egress) and the best case for a rented dedicated server (flat price, big RAM and NVMe, unlimited traffic). The price gap (about 5x against AWS, 5 to 13x against PaaS) is the whole argument. What you pay for in the other options (managed failover, autoscaling, multi-region) does not matter yet at our size, and the one thing that does, failure recovery, we have to design anyway (see below).

## Decision

### 1. Topology at launch

One Hetzner dedicated **AX42** (EUR 99/month) in a German or Finnish datacentre, running everything stateful: Postgres, the Rust position-index service, ingest workers, the Node API and name search. The server is behind **Cloudflare's CDN**. Web static assets are served from the CDN edge (Cloudflare Pages), and public API `GET`s are cached there per ADR 0006. Vercel stays the fallback for the static site if Pages disappoints; the site is plain static files either way.

```mermaid
graph LR
  user[Browser / desktop / mobile] --> cdn[Cloudflare CDN]
  cdn -->|static assets| pages[Pages: web build]
  cdn -->|cache miss, /v1| box
  subgraph box [Hetzner AX42, one box]
    api[Node API] --> pg[(Postgres)]
    api --> pos[position-index, RocksDB]
    ing[ingest workers] --> pg
    ing --> pos
  end
  box -->|WAL + checkpoints| sb[(Storage Box, other DC)]
```

Why AX42 and not AX102: the nominal data (about 170 GB) and RAM (64 GB) fit, it is EUR 160 per month cheaper, and the unknown (Lichess aggregate size) can be measured before we pay for more. **Gate:** do not ingest Lichess aggregates until we have measured them on one monthly dump. If the 350 GB worst case looks likely, move to AX102 (or the AX42 with larger drives if the order page offers it) *before* ingesting; moving the data later is the expensive part.

Region: Germany or Finland. Users in India will see roughly 130 to 180 ms round trip to Europe on a cache miss (estimate). That is acceptable because cache hits come from the nearest edge, the opening tree is not on the critical path of typing a move, and review runs Stockfish locally. If measurements disagree, the first lever is a longer edge cache, not a new region.

### 2. Environments

- **Local**: `docker compose` with Postgres and a tiny dataset; the Rust service runs from `cargo run`.
- **Staging**: a small Hetzner Cloud VM (shared plans start around EUR 5.49 to 5.99 per month, [Hetzner Cloud](https://www.hetzner.com/cloud/); exact plan to be chosen) with about 1% of the data (100K games, a few GB). It runs the same containers and the same deploy script as production, so deploys are rehearsed. Never copy user data into staging.
- **Production**: the AX42.
- **Web previews**: one static preview per PR from the CDN host.
- **Deploys**: containers built in CI and pushed to GHCR, pulled onto the box and started with Docker Compose by a GitHub Actions job over SSH (boring on purpose; Kubernetes is not worth its operating cost for one machine). OS configuration is in an Ansible playbook in the repo, so a replacement server is one command away.

### 3. Backups

- **Postgres**: continuous WAL archiving plus a weekly base backup with pgBackRest or WAL-G, to a **Hetzner Storage Box** (BX21: 5 TB for EUR 10.90 per month, [Storage Box](https://www.hetzner.com/storage/storage-box/)) in a *different* datacentre than the server, with `archive_timeout = 300` so at most five minutes of WAL is ever unarchived.
- **RocksDB index**: a weekly `Checkpoint` (hard-linked, nearly free to take) copied to the Storage Box. The index is a *derived* store, because everything in it can be rebuilt by replaying ingest from Postgres and the raw PGN archive. So losing it costs time, not data.
- **Raw PGN archive and Lichess dumps**: kept in the Storage Box. Config and secrets in the repo (encrypted) and a password manager.
- **Restore test**: a restore into the staging VM once a month, in the calendar. An untested backup is a hope, not a backup.
- 3-2-1: production disks (RAID 1) + Storage Box + an occasional offline copy of the Postgres base backup on a laptop or object store. The Storage Box is the same vendor, so a vendor-level incident (billing, account lock) takes out both box and backups; the third copy is the answer to that.

### 4. Failure modes and recovery targets

The single box is a **single point of failure**. We accept that for launch and make the recovery fast and rehearsed.

| Failure | Effect | Recovery |
| --- | --- | --- |
| One NVMe drive dies | None (RAID 1) | Replace the drive, rebuild the mirror |
| Process crash, bad deploy | Partial or full outage | Compose restarts, rollback to the previous image tag (minutes) |
| Whole server lost (hardware, datacentre) | Origin down | Order a replacement, run Ansible, restore Postgres, restore index checkpoint, re-run recent ingest |
| Index corrupted | Search and opening tree down | Restore last checkpoint, replay ingest since then, or rebuild from PGN (hours) |
| Account or vendor lock | Box and backups both unreachable | Offline copy plus another provider (the exit strategy) |

**Targets** (an honest budget, not an SLA):

- **RPO**: Postgres at most **5 minutes** (WAL archiving). Index: no data loss, only rebuild time, because the index is derived and ingest is idempotent. User data (annotations, repertoires, imports) lives in Postgres and shares its RPO.
- **RTO**: **4 hours** for full loss of the box. Arithmetic (estimate): new server provisioned 1 to 2 h (stock and delivery vary) + Ansible 0.5 h + Postgres base restore 15 GB / 110 MB/s = 2.5 min plus WAL replay about 10 min + index checkpoint copy 170 GB / 110 MB/s = about 26 min (worst case 615 GB = about 93 min) + cache warm-up 15 min = **about 2.5 to 4.5 hours**. Reality may be worse the first time; the monthly restore drill tells us.
- **Availability goal**: 99.5% per month = 0.5% x 730 h = **3.65 h** of allowed downtime. One full-box failure spends the whole budget, which we accept for now.
- **Degraded mode**: public pages and the web app are served by the CDN with `stale-while-revalidate` and `stale-if-error` for up to 24 hours, so a lost origin looks like "stale data, no new imports" to anonymous visitors, not an outage. The review feature runs the engine on the client and keeps working with the opening tree unavailable.

### 5. Evolution path

Triggers are measured, not guessed. Each step is also a failure-mode improvement.

| Step | Trigger | Change | New cost (estimate) |
| --- | --- | --- | --- |
| 1. Bigger box | NVMe above 60% full, or page-cache hit rate dropping and p95 latency rising | Move to AX102 (restore from backup onto the new box, flip the CDN origin) | +EUR 160/month |
| 2. Split ingest from serving | Ingest bursts hurt API latency | Second box (AX42 class) for workers and compaction; it ships RocksDB checkpoints to the serving box | +EUR 99/month |
| 3. Postgres standby | Revenue or users that cannot tolerate hours of downtime | Streaming replica on a second box (also serves read-only queries). RPO about 0, RTO minutes with manual promotion | +EUR 99 to 259/month |
| 4. Index read replicas | Query load exceeds one box after CDN hit rate is already high | Two or more read-only copies of the index behind a load balancer, fed by checkpoint shipping or RocksDB secondary instances | one box per replica |
| 5. Shard the index | Data above one box's NVMe, for example 100M+ games, or Lichess detail beyond about 1 TB | Shard by Zobrist hash prefix. Opening-tree lookups hit one shard. Material and pattern search must scatter-gather across shards and merge, so that is the cost | N boxes |

Vertical first (steps 1 and 2) is cheaper and simpler than horizontal, and most of what we do (point lookups by hash) shards cleanly later.

### 6. Monthly cost table

| Item | Monthly | Source / note |
| --- | --- | --- |
| Hetzner AX42 | EUR 99.00 | [AX42](https://www.hetzner.com/dedicated-rootserver/ax42/) (plus EUR 49 one-time setup) |
| Storage Box BX21, 5 TB | EUR 10.90 | [Storage Box](https://www.hetzner.com/storage/storage-box/) |
| Staging VM | about EUR 6 | [Hetzner Cloud](https://www.hetzner.com/cloud/) from EUR 5.49 to 5.99 (estimate: plan not chosen) |
| Cloudflare Free + Pages | $0 | [plans](https://www.cloudflare.com/plans/) |
| Domain | about EUR 1 | estimate |
| **Launch total** | **about EUR 117 (excluding VAT)** | |
| Growth variant (AX102) | about EUR 277 | AX102 EUR 259 + the rest as above |

Hetzner prices exclude VAT; the VAT rate depends on country and billing details (unresolved here).

### 7. Exit strategy

Nothing is Hetzner-specific beyond the order form: services run in containers, state is in standard formats (Postgres base backup and WAL, RocksDB checkpoints, raw PGN), OS setup is Ansible, and DNS and the CDN are on Cloudflare, so moving the origin means restoring backups elsewhere and changing one origin address. A move to a hyperscaler (for example an i4i-class instance) is possible at about 5x the cost; the real expense is the day of work, which the monthly restore drill already rehearses.

## Consequences

- The bill is flat and small (about EUR 117 per month), which fits a personal-funded project and makes cost predictable.
- We carry the operational work a PaaS would do for us: OS patching, backups, monitoring, disk failures. That is a deliberate trade, and also the learning goal of the project.
- A single box means real downtime when it fails; the CDN hides it for readers, not for imports or writes. We accept up to 4 hours RTO and 5 minutes RPO until user numbers justify step 3.
- Dedicated hardware cannot be resized in place: growth steps are a migration (provision, restore, flip). That is why the monthly restore drill matters.
- The sizing numbers are estimates. The Lichess aggregate size in particular can change the box choice, which is why it gates ingest.
- Public API cacheability (ADR 0006) stops being nice-to-have and becomes capacity planning: the CDN hit rate is what lets one 8-core box serve public traffic.
- Latency for uncached requests from India is higher than a hyperscaler region in Mumbai would give. We trade that for cost and mitigate it with the edge cache.
- Not decided here: monitoring and alerting stack, the exact drive layout (RAID 1 across both NVMe vs one for data and one for WAL), and the Meilisearch vs trigram choice.

## Rejected options

- **AWS / GCP at launch**: 3 to 5x the cost for features we cannot use yet; revisit when downtime has a price.
- **Fly, Railway, Render**: metered RAM and egress; the index is RAM and disk heavy, so the bill is the worst case for their pricing model. Managed Postgres is the one thing they do well, and it is not enough.
- **Vercel for everything**: it hosts the static site well but cannot host the index. Kept as the frontend fallback.
- **Two boxes on day one**: better availability, double the cost, and operational complexity before we have users. The evolution table says when.
- **Kubernetes**: a cluster for one machine is overhead without benefit.
