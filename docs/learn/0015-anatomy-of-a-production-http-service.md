# 0015 · Anatomy of a production HTTP service

## The idea

"Return JSON from a route" is the easy 5% of a service. The rest is what makes it **operable**: it refuses to start when misconfigured, every log line can be tied to one request, it stops without dropping work, and its errors are machine-readable. This note covers the five pieces `apps/api` has from day one, and why the server is built as a function.

### 1. Config: twelve-factor, validated at start-up

The [twelve-factor](https://12factor.net/config) rule: anything that varies between deploys (ports, URLs, secrets, log level) lives in **environment variables**, never in code or in files committed per environment. The same build then runs on a laptop, in CI and in production; only the environment differs.

Env vars are untyped strings, so `PORT="80 80"` or a missing `DATABASE_URL` would otherwise surface hours later as `NaN` or `undefined is not a function`. Kingside parses the environment **once, at boot**, with a zod schema (`src/config.ts`):

- Types are coerced (`"8080"` becomes `8080`, `"true"` becomes `true`) and defaults are explicit.
- Every problem is reported at once, then the process exits with status 1. This is **fail fast**: a bad deploy is caught by the orchestrator's health check in seconds, not by a user.
- The result is a frozen object passed down as an argument. Nothing else reads `process.env`, so config is visible in one file and trivial to override in a test.

### 2. Structured logging and request IDs

A line like `Error: connection reset` is useless at 3 a.m. A **structured** log is one JSON object per line (`{"level":50,"requestId":"req_...","msg":"..."}`), so a log system can filter on fields. pino writes that in production; `pino-pretty` makes it readable, but only in development because pretty-printing costs CPU and breaks log shippers.

The **request ID** is the join key:

1. Take `X-Request-Id` from the caller if it is well formed (a gateway or another service may have started a trace), else mint `req_<uuid>`. A strict alphabet and length limit stops a client from injecting newlines or megabytes into your logs.
2. Fastify attaches the ID to a child logger, so every `request.log.*` line carries it automatically.
3. The ID is echoed in the `X-Request-Id` response header and in the `requestId` member of every error body.

A user reports "it failed, ID `req_01...`" and one search shows the whole story. This is the single-service form of **correlation**; passing the same header to downstream calls (the Rust index, later) extends the trace across services, which is what OpenTelemetry formalises.

**Redaction** is a second safety net: the logger replaces `authorization`, `cookie` and similar header values with `[redacted]` even if someone logs a whole object by accident. Secrets leak into logs far more often than through attacks.

### 3. Graceful shutdown

Deploys, scaling and crashes all end with the platform sending **SIGTERM**, waiting a grace period (Docker: 10 s by default), then **SIGKILL**. SIGKILL cannot be caught, so anything not finished by then is lost: a half-written import, a response the client was waiting for.

Graceful shutdown (`src/shutdown.ts`) uses the grace period:

1. On SIGTERM or SIGINT, stop accepting new connections (`server.close()`).
2. Let in-flight requests finish. Responses sent now carry `Connection: close`, so clients drop their keep-alive sockets instead of leaving idle connections that block the exit.
3. Run close hooks (database pool, queues; later issues register theirs with `onClose`).
4. Exit 0. A **timer** guards the whole thing: if draining exceeds `SHUTDOWN_TIMEOUT_MS`, log it and exit 1, so a stuck request cannot hold a deploy hostage. Keep the timeout shorter than the platform's kill timer.

The shutdown function is idempotent: a second signal during draining must not start a second close.

**Liveness vs readiness.** These are different questions:

- *Liveness*: "is the process alive, or should I restart it?" Answered by `GET /healthz`, which must stay cheap and must **not** check the database (a database outage would make the platform restart healthy API processes in a loop).
- *Readiness*: "should I send traffic to this instance now?" It is false while booting, while a dependency is down, and, importantly, **as soon as shutdown starts**, so a load balancer stops routing to an instance that is draining. Readiness arrives with #107.

### 4. Error contracts: RFC 9457

Clients need to branch on errors without parsing English. [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) defines `application/problem+json`: `type` (a stable URI, the thing code switches on), `title`, `status`, `detail` (human, may change), `instance` (which request). Kingside adds `requestId` and, for validation failures, `errors[]` with an RFC 6901 **JSON pointer** (`/rating`) and the part of the request it refers to (`body`, `query`, ...), so a form can highlight the field.

One central error handler (`src/errors.ts`) produces every non-2xx body: unknown routes, schema failures, framework errors and crashes. Two rules inside it: 4xx messages are for the caller and are echoed; 5xx messages are **never** echoed (stack traces and SQL fragments help attackers), the real error goes to the log under the same `requestId` instead. The query string is dropped from `instance` because it may contain tokens.

### 5. Why the server is a factory

`buildServer(config)` returns a configured Fastify instance and **does not listen**. `main.ts` is the only file that reads the environment, opens a port, installs signal handlers and calls `process.exit`.

Why split them:

- **No global state.** A module-level `const app = Fastify()` is shared by every test in the process. A function gives each test a fresh app with its own config.
- **No port.** `app.inject()` pushes a fake request straight through routing, hooks and validation without a socket, so tests are fast, parallel-safe and never hit "address in use".
- **Side effects at the edge.** Exiting the process or calling `listen` inside library code makes it untestable. The shutdown logic takes an `exit` callback so a test can assert the exit code instead of killing the test runner.
- **Composition.** Domain modules are plugins passed in, mounted under `/v1`. Tests mount a throw-away module to exercise the error contract without any real feature existing.

This is **dependency injection without a framework**: pass in what a unit needs (config, modules, an exit function) and the unit becomes easy to test.

## How Kingside uses it

| Piece | Where |
| --- | --- |
| Validated config | `apps/api/src/config.ts`, `.env.example` |
| Request id, log redaction, security headers, CORS allow-list | `apps/api/src/request-id.ts`, `apps/api/src/server.ts` |
| Problem+json handler | `apps/api/src/errors.ts` |
| Graceful shutdown | `apps/api/src/shutdown.ts`, wired in `apps/api/src/main.ts` |
| Factory + `inject()` tests | `buildServer` in `apps/api/src/server.ts`, `*.test.ts` |

## Try it

1. `PORT=abc pnpm --filter @kingside/api start` prints the config error and exits 1.
2. `pnpm --filter @kingside/api dev`, then `curl -i localhost:3000/nope -H 'x-request-id: demo-1'` and find `demo-1` in the server log.
3. Add a 5 s `await` to a test route, send a request, press Ctrl+C in the server window, and watch the response still arrive.

## Further reading

- [The Twelve-Factor App: Config](https://12factor.net/config) and [Disposability](https://12factor.net/disposability)
- [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457)
- Kubernetes docs: [Pod lifecycle, termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination) and [liveness, readiness and startup probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)
- Fastify docs: [Logging](https://fastify.dev/docs/latest/Reference/Logging/) and [Testing with inject](https://fastify.dev/docs/latest/Guides/Testing/)
