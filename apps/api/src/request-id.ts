import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";

export const REQUEST_ID_HEADER = "x-request-id";

// A caller-supplied id lands in logs and response headers, so accept only a
// conservative alphabet and length. Anything else gets a fresh id (no log injection).
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

/** Reuse the caller's `X-Request-Id` (so one id follows a call across services) or mint one. */
export function generateRequestId(request: IncomingMessage): string {
  const incoming = request.headers[REQUEST_ID_HEADER];
  const candidate = Array.isArray(incoming) ? incoming[0] : incoming;
  return candidate && SAFE_REQUEST_ID.test(candidate) ? candidate : `req_${randomUUID()}`;
}
