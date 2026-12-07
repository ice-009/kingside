import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { importPr, parsePr } from "../import-pr.mjs";
import { openStore } from "../store.mjs";

const sample = JSON.parse(readFileSync(new URL("../samples/386.json", import.meta.url)));
test("decisions survive reopening and stay on their original revision", () => {
  const dir = mkdtempSync(join(tmpdir(), "review-test-"));
  const path = join(dir, "reviews.sqlite");
  let db = openStore(path);
  try {
    const original = db.add(sample);
    db.decide(original, "castling", "Inspected", "Compared strict and repaired output.");
    db.close();
    db = openStore(path);
    assert.equal(db.read(original).decisions.length, 1);
    const current = db.add({ ...sample, head: "new-head" });
    assert.deepEqual(db.read(current).decisions, []);
    assert.equal(db.read(current).prior[0].revision, original);
    assert.throws(() => db.decide(current, "unknown", "Inspected", ""));
    assert.equal(db.add(sample), original);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("a moving head invalidates a live import", async () => {
  let calls = 0;
  const stub = async () =>
    [
      { head: { sha: "one" }, base: { sha: "base" }, changed_files: 1 },
      [{ filename: "x" }],
      { head: { sha: "two" }, base: { sha: "base" } },
    ][calls++];
  await assert.rejects(importPr(sample.url, [], stub), /revision changed/);
});
test("only the exact revision gets the curated evidence", async () => {
  assert.equal(
    await importPr(sample.url, [sample], async () => ({
      head: { sha: sample.head },
      base: { sha: sample.base },
    })),
    sample,
  );
  const pr = {
    title: "Update",
    head: { sha: "new" },
    base: { sha: sample.base },
    html_url: sample.url,
    changed_files: 1,
  };
  const current = await importPr(sample.url, [sample], async (p) =>
    p.includes("/files?")
      ? [
          {
            filename: "main.rs",
            status: "modified",
            patch: "",
            additions: 1,
            deletions: 1,
          },
        ]
      : pr,
  );
  assert.equal(current.questions[0].kind, "file");
  assert.equal(current.files.length, 1);
  assert.throws(() => parsePr("https://example.com/r/r/pull/1"));
});
