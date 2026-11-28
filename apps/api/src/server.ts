import type { Writable } from "node:stream";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import Fastify, { type FastifyPluginAsync, LogController } from "fastify";
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import type { Config } from "./config.ts";
import { errorHandler, notFoundHandler } from "./errors.ts";
import { generateRequestId, REQUEST_ID_HEADER } from "./request-id.ts";

export interface BuildServerOptions {
  /**
   * Domain plugins (`src/modules/<domain>`), mounted under `/v1` (ADR 0006).
   * Tests pass their own to exercise the error contract.
   */
  modules?: readonly FastifyPluginAsync[];
  /** Where log lines go (default: stdout). Tests pass a stream to assert on them. */
  logStream?: Writable;
}

/**
 * Build the server without starting it. A factory (not a module-level singleton)
 * means tests can create a fresh, isolated app per test with their own config and
 * drive it with `app.inject()`, no port needed. `main.ts` is the only place that
 * listens on a socket and handles signals.
 */
export function buildServer(config: Config, options: BuildServerOptions = {}) {
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      ...(options.logStream ? { stream: options.logStream } : {}),
      // Redact credentials at the logger, so no code path can leak them by accident.
      redact: {
        paths: [
          "*.headers.authorization",
          "*.headers.cookie",
          '*.headers["set-cookie"]',
          '*.headers["x-api-key"]',
        ],
        censor: "[redacted]",
      },
      // Pretty output only on a developer's terminal; production logs stay one JSON
      // object per line so log shippers can parse them.
      ...(config.NODE_ENV === "development" && !options.logStream
        ? { transport: { target: "pino-pretty", options: { colorize: true } } }
        : {}),
    },
    // Our own id generator replaces Fastify's `req-1` counter (see request-id.ts).
    genReqId: generateRequestId,
    // Log the id under the same name the problem document uses, so grep finds both.
    logController: new LogController({ requestIdLogLabel: "requestId" }),
    trustProxy: config.TRUST_PROXY,
    // Shutdown must not hang on idle keep-alive sockets (in-flight requests still finish).
    forceCloseConnections: "idle",
  }).withTypeProvider<ZodTypeProvider>();

  // Route schemas are zod. These two compilers make Fastify validate requests and
  // serialise responses with them, and give handlers inferred types.
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  // OpenAPI hook (#83): register @fastify/swagger here, before the routes, with
  // `transform: jsonSchemaTransform` from fastify-type-provider-zod. Route schemas
  // declared below then become the committed spec (ADR 0006, section 1).

  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  // Echo the id so a client or support ticket can quote it and we can find the logs.
  app.addHook("onRequest", async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  // During shutdown, tell clients to drop their keep-alive connection after the
  // response. Otherwise a drained connection sits idle and close() waits for it.
  app.addHook("onSend", async (_request, reply) => {
    if (!app.server.listening) reply.header("connection", "close");
  });

  app.register(helmet);
  app.register(cors, { origin: [...config.CORS_ORIGINS] });

  // Liveness only: "the process is up and the event loop answers". Readiness
  // (database, index reachable) and the full health design belong to #107.
  app.get("/healthz", async () => ({ status: "ok" }));

  // Everything public lives under a major-version prefix (ADR 0006, section 3).
  app.register(
    async (v1) => {
      for (const module of options.modules ?? []) {
        await v1.register(module);
      }
    },
    { prefix: "/v1" },
  );

  return app;
}

export type Server = ReturnType<typeof buildServer>;
