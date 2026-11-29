# 0020 · Reproducible development environments

## The idea

"Works on my machine" is a bug report about the environment, not the code. A **reproducible development environment** means a new contributor (or CI, or you in six months) gets the same Postgres, the same search engine and the same object store with one command. Kingside's `compose.yaml` is that command: `pnpm dev:up`.

## Containers vs VMs vs native

| | Native install (brew, apt) | Container | Virtual machine |
| --- | --- | --- | --- |
| Isolation | none; versions collide across projects | process-level: own filesystem, network and process tree, shared host kernel | full: own kernel |
| Start-up | instant | about a second | tens of seconds |
| Cost | none | tiny (MBs) | GBs of disk and RAM |
| Reproducible | no ("which Postgres is on this Mac?") | yes, the image is the spec | yes, but heavy |

A container is not a small VM: it is an ordinary Linux process with its own view of files, network and PIDs (namespaces) and resource limits (cgroups). On macOS and Windows Docker Desktop runs one hidden Linux VM and puts all containers in it, which is why bind-mounted files can be slower there. Kingside runs only the *dependencies* in containers and the app natively, so the TypeScript watch loop stays fast.

## Dev/prod parity (twelve-factor)

[Factor X](https://12factor.net/dev-prod-parity) says keep development, staging and production as similar as possible. Backing services are the classic trap: SQLite in dev and Postgres in production hides every SQL dialect and locking difference until deploy day. Kingside runs the **real** Postgres major version locally, with the same extensions (`pg_trgm`) the production database will have. Connection details come from environment variables ([factor III](https://12factor.net/config), see note 0015), so swapping `127.0.0.1:5432` for a production URL needs no code change. Parity has limits: one Postgres instance on a laptop says nothing about failover or replication lag.

## Named volumes and persistence

A container's filesystem is disposable: remove the container and its writes vanish. State has to live outside it.

- **Named volume** (`postgres-data:`): Docker owns the storage location. Survives `down`, is fast on every OS, and is the right default for databases.
- **Bind mount** (`./infra/postgres/init:/docker-entrypoint-initdb.d:ro`): a host folder. Good for files *you* edit (init scripts, config), mounted read-only here so a container cannot change your repo.
- `docker compose down` keeps volumes; `down --volumes` deletes them. That is exactly the difference between `pnpm dev:down` and `pnpm dev:reset`.

The Postgres image only runs `/docker-entrypoint-initdb.d` scripts when the data directory is **empty**. That is why changing the init script has no effect until you reset: init is "first boot" logic, not "every boot" logic. Real schema changes belong in migrations (issue #368), which are safe to re-run.

## Health checks and `depends_on` conditions

"The container started" is not "the database accepts connections". Postgres needs seconds to recover its WAL before it answers. Docker can run a **health check** command repeatedly (`pg_isready`, `curl /health`) and mark the container `healthy` only when it passes. Then:

```yaml
depends_on:
  minio:
    condition: service_healthy
```

makes the bucket job wait for MinIO to be *ready*, not merely *running*. `service_completed_successfully` is the sibling for one-shot jobs. Plain `depends_on` without a condition only orders start-up and is the classic source of flaky "connection refused" races. `docker compose up --wait` blocks until every health-checked service is healthy, so the next command in a script (migrations, tests) can assume a working stack. One catch we hit: `--wait` counts a container that has *exited* as a failure, even with status 0, so one-shot jobs like the bucket bootstrap are run in a separate `docker compose up minio-init` step. It is the same readiness-versus-liveness idea Kubernetes probes use, and the API's own readiness endpoint (#107) will build on it.

## Why digests matter (supply chain)

A tag like `postgres:18` is a **mutable pointer**. Whoever controls the registry account, or whoever compromises it, can push different bytes under the same tag, and your next `docker pull` runs them with access to your files and network. A digest (`@sha256:...`) is the hash of the image manifest, so it names exactly one set of bytes; changing a single byte changes it. Kingside pins both: the tag is for humans (what version is this?), the digest is for the machine (which bytes exactly?). That also makes builds reproducible, since a rebuilt `18.6` with a patched base layer would otherwise silently differ between two laptops.

Pinning has a cost: nobody patches for you, so automation has to. Dependabot's `docker-compose` ecosystem opens PRs that bump tag and digest together, with a 14-day `cooldown` so a brand-new release (the window in which most malicious or broken ones are caught) is never proposed. `pnpm check:compose` fails CI if an image loses its digest, uses a floating tag, or a port stops being bound to loopback.

## How Kingside uses it

- `compose.yaml`: Postgres 18, Meilisearch, MinIO, a bucket bootstrap job and a placeholder position-index build behind a profile.
- `scripts/check-compose.ts`: policy as code over the resolved Compose model; `scripts/dev-stack-health.ts`: end-to-end smoke test; both run in the CI `dev-stack` job.
- `infra/postgres/init`: first-boot SQL (extension, test database).

## Further reading

- [Compose startup order and healthchecks](https://docs.docker.com/compose/how-tos/startup-order/)
- [Twelve-Factor App: dev/prod parity](https://12factor.net/dev-prod-parity)
- [Docker: pin base image versions by digest](https://docs.docker.com/build/building/best-practices/#pin-base-image-versions)
- Julia Evans, [How containers work](https://jvns.ca/blog/2016/10/10/what-even-is-a-container/)
