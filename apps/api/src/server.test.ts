import { Writable } from "node:stream";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildServer } from "./server.ts";
import { testConfig } from "./test-helpers.ts";

const gamesModule: FastifyPluginAsync = async (app) => {
  app.withTypeProvider<ZodTypeProvider>().post(
    "/games",
    {
      schema: {
        body: z.object({ white: z.string().min(1), rating: z.number().int().min(0) }),
        querystring: z.object({ limit: z.coerce.number().int().max(100).default(50) }),
        response: { 201: z.object({ id: z.string(), white: z.string() }) },
      },
    },
    async (request, reply) => reply.status(201).send({ id: "g_1", white: request.body.white }),
  );
  app.get("/boom", async () => {
    throw new Error("secret database password in message");
  });
};

let app: ReturnType<typeof buildServer>;
function start(env: Record<string, string> = {}) {
  app = buildServer(testConfig(env), { modules: [gamesModule] });
  return app;
}
afterEach(async () => {
  await app.close();
});

describe("liveness", () => {
  it("GET /healthz answers ok", async () => {
    const res = await start().inject({ url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });
});

describe("request ids", () => {
  it("mints an id and echoes it in the header", async () => {
    const res = await start().inject({ url: "/healthz" });
    expect(res.headers["x-request-id"]).toMatch(/^req_[0-9a-f-]{36}$/);
  });

  it("reuses a well-formed caller id", async () => {
    const res = await start().inject({ url: "/healthz", headers: { "x-request-id": "abc-123" } });
    expect(res.headers["x-request-id"]).toBe("abc-123");
  });

  it("replaces an unsafe caller id", async () => {
    const res = await start().inject({
      url: "/healthz",
      headers: { "x-request-id": "bad id\twith spaces" },
    });
    expect(res.headers["x-request-id"]).toMatch(/^req_/);
  });

  it("puts the same id in the problem body", async () => {
    const res = await start().inject({ url: "/nope", headers: { "x-request-id": "trace-1" } });
    expect(res.json().requestId).toBe("trace-1");
  });
});

describe("problem+json errors", () => {
  it("returns a 404 problem for unknown routes", async () => {
    const res = await start().inject({ url: "/v1/missing?token=secret" });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/);
    expect(res.json()).toMatchObject({
      type: "https://docs.kingside.example/problems/not-found",
      title: "Not Found",
      status: 404,
      instance: "/v1/missing",
      requestId: res.headers["x-request-id"],
    });
  });

  it("returns a 400 problem with JSON-pointer errors for an invalid body", async () => {
    const res = await start().inject({
      method: "POST",
      url: "/v1/games",
      payload: { white: "", rating: "high", extra: 1 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/);
    const body = res.json();
    expect(body.type).toBe("https://docs.kingside.example/problems/validation-failed");
    expect(body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ pointer: "/white", in: "body" }),
        expect.objectContaining({ pointer: "/rating", in: "body" }),
      ]),
    );
  });

  it("labels query-string errors with their location", async () => {
    const res = await start().inject({
      method: "POST",
      url: "/v1/games?limit=500",
      payload: { white: "Carlsen", rating: 2800 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0]).toMatchObject({ pointer: "/limit", in: "query" });
  });

  it("returns a 400 problem for malformed JSON", async () => {
    const res = await start().inject({
      method: "POST",
      url: "/v1/games",
      headers: { "content-type": "application/json" },
      payload: "{not json",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().type).toBe("https://docs.kingside.example/problems/bad-request");
  });

  it("hides internals of unexpected errors", async () => {
    const res = await start().inject({ url: "/v1/boom" });
    expect(res.statusCode).toBe(500);
    expect(res.json().detail).toBe("An unexpected error occurred.");
    expect(res.body).not.toContain("password");
  });
});

describe("routing and plugins", () => {
  it("mounts modules under /v1 with zod-validated routes", async () => {
    const res = await start().inject({
      method: "POST",
      url: "/v1/games",
      payload: { white: "Carlsen", rating: 2882 },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ id: "g_1", white: "Carlsen" });
    expect((await app.inject({ method: "POST", url: "/games" })).statusCode).toBe(404);
  });

  it("sets security headers", async () => {
    const res = await start().inject({ url: "/healthz" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("allows only configured CORS origins", async () => {
    const server = start({ CORS_ORIGINS: "tauri://localhost" });
    const allowed = await server.inject({
      url: "/healthz",
      headers: { origin: "tauri://localhost" },
    });
    const denied = await server.inject({
      url: "/healthz",
      headers: { origin: "https://evil.example" },
    });
    expect(allowed.headers["access-control-allow-origin"]).toBe("tauri://localhost");
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("logging", () => {
  it("logs the request id and redacts credentials", async () => {
    const lines: string[] = [];
    const logStream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    app = buildServer(testConfig({ LOG_LEVEL: "info" }), {
      logStream,
      modules: [
        async (v1) => {
          // Deliberately log headers: the redaction must catch them.
          v1.get("/echo", async (request) => {
            request.log.info({ incoming: { headers: request.headers } }, "headers");
            return {};
          });
        },
      ],
    });
    await app.inject({
      url: "/v1/echo",
      headers: { authorization: "Bearer s3cret", "x-request-id": "trace-9" },
    });
    const output = lines.join("");
    expect(output).toContain('"requestId":"trace-9"');
    expect(output).toContain("[redacted]");
    expect(output).not.toContain("s3cret");
  });
});
