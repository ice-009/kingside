import type { IncomingMessage } from "node:http";
import { describe, expect, it } from "vitest";
import { generateRequestId } from "./request-id.ts";

const req = (headers: IncomingMessage["headers"]) => ({ headers }) as IncomingMessage;

describe("generateRequestId", () => {
  it("takes the first value when the header repeats", () => {
    expect(generateRequestId(req({ "x-request-id": ["a1", "b2"] }))).toBe("a1");
  });

  it("rejects over-long ids", () => {
    expect(generateRequestId(req({ "x-request-id": "x".repeat(129) }))).toMatch(/^req_/);
  });
});
