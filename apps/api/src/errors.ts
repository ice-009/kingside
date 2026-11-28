import { STATUS_CODES } from "node:http";
import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";

/**
 * Errors as RFC 9457 `application/problem+json` (ADR 0006, section 4).
 * `type` is a stable URI clients branch on; `title`/`detail` are for humans.
 */

// Placeholder until the project owns a domain (see ADR 0006).
export const PROBLEM_BASE_URI = "https://docs.kingside.example/problems";

export const PROBLEM_CONTENT_TYPE = "application/problem+json; charset=utf-8";

export interface ProblemFieldError {
  /** RFC 6901 JSON pointer to the offending value inside `in`. "" is the whole value. */
  pointer: string;
  /** Which part of the request: body, query, params or headers. */
  in: "body" | "query" | "params" | "headers";
  detail: string;
}

export interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance: string;
  requestId: string;
  errors?: ProblemFieldError[];
}

const SLUGS: Record<number, string> = {
  400: "bad-request",
  401: "unauthorized",
  403: "forbidden",
  404: "not-found",
  405: "method-not-allowed",
  406: "not-acceptable",
  409: "conflict",
  413: "payload-too-large",
  415: "unsupported-media-type",
  422: "unprocessable-content",
  429: "rate-limited",
  500: "internal-error",
  503: "unavailable",
};

const LOCATIONS: Record<string, ProblemFieldError["in"]> = {
  body: "body",
  querystring: "query",
  params: "params",
  headers: "headers",
};

function problemFor(
  request: FastifyRequest,
  status: number,
  detail: string | undefined,
  extra: { slug?: string; errors?: ProblemFieldError[] } = {},
): Problem {
  const slug = extra.slug ?? SLUGS[status] ?? (status >= 500 ? "internal-error" : "bad-request");
  return {
    type: `${PROBLEM_BASE_URI}/${slug}`,
    title: STATUS_CODES[status] ?? "Error",
    status,
    ...(detail === undefined ? {} : { detail }),
    // Path only, no query string: it can carry tokens or personal data.
    instance: request.url.split("?")[0] ?? request.url,
    requestId: request.id,
    ...(extra.errors ? { errors: extra.errors } : {}),
  };
}

function send(reply: FastifyReply, problem: Problem): FastifyReply {
  return reply.status(problem.status).header("content-type", PROBLEM_CONTENT_TYPE).send(problem);
}

/** Handler for requests that matched no route. */
export function notFoundHandler(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return send(
    reply,
    problemFor(request, 404, `No route matches ${request.method} ${request.url.split("?")[0]}.`),
  );
}

/** Handler for everything thrown inside a request, including schema validation failures. */
export function errorHandler(
  error: FastifyError,
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  if (hasZodFastifySchemaValidationErrors(error)) {
    const location = LOCATIONS[error.validationContext ?? "body"] ?? "body";
    const errors = error.validation.map((item) => ({
      // The zod provider reports a bare "/" for the root; RFC 6901 spells that "".
      pointer: item.instancePath === "/" ? "" : item.instancePath,
      in: location,
      detail: item.message ?? "Invalid value.",
    }));
    return send(
      reply,
      problemFor(request, 400, "The request did not match the expected shape.", {
        slug: "validation-failed",
        errors,
      }),
    );
  }

  const status =
    typeof error.statusCode === "number" && error.statusCode >= 400 ? error.statusCode : 500;

  if (status >= 500) {
    // Log the real error with the request id, but never leak internals to the client.
    request.log.error({ err: error }, "unhandled error");
    return send(reply, problemFor(request, status, "An unexpected error occurred."));
  }

  // Framework 4xx errors (malformed JSON, payload too large, ...) have safe messages.
  return send(reply, problemFor(request, status, error.message));
}
