import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { draftReview, nextPendingIndex, relatedTest } from "../src/review-tools.ts";

const sample = JSON.parse(readFileSync(new URL("../samples/386.json", import.meta.url)));
test("a partial draft contains only current decisions and links to the reviewed revision", () => {
  const review = {
    ...sample,
    decisions: [
      {
        question: "castling",
        outcome: "Needs evidence",
        note: "Check the rook.",
      },
    ],
    prior: [{ question: "king", outcome: "Inspected", note: "Historical note." }],
  };
  const draft = draftReview(review);
  assert.ok(draft.includes("1 of 4"));
  assert.ok(draft.includes("Check the rook."));
  assert.ok(draft.includes("/blob/" + sample.head + "/"));
  assert.ok(!draft.includes("Historical note."));
});
test("continuation wraps to the first pending item and finishes when all have decisions", () => {
  const ids = sample.questions.map((q) => q.id);
  assert.equal(nextPendingIndex(sample.questions, new Set(ids.slice(1)), 3), 0);
  assert.equal(nextPendingIndex(sample.questions, new Set(ids), 2), -1);
});
test("suggest only a unique changed test for the same module", () => {
  const paths = ["app/__tests__/clock.test.tsx", "lib/clock.spec.ts"];
  const files = paths.map((path) => ({ path, status: "modified" }));
  assert.equal(relatedTest("app/clock.ts", files), files[0]);
  assert.equal(
    relatedTest("app/clock.ts", [...files, { path: "app/clock.spec.ts", status: "added" }]),
    undefined,
  );
  assert.equal(relatedTest("app/clock.ts", [{ path: paths[0], status: "removed" }]), undefined);
});
