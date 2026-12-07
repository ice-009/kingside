import type { ChangedFile, Question, Review } from "./types";

export function relatedTest(source: string, files: ChangedFile[]): ChangedFile | undefined {
  const ext = source.match(/\.(?:[cm]?[jt]sx?)$/);
  if (!ext || /\.(?:test|spec)\.[^.]+$/.test(source)) return;
  const slash = source.lastIndexOf("/") + 1;
  const dir = source.slice(0, slash);
  const name = source.slice(slash, -ext[0].length);
  const candidates = files.filter(({ path, status }) => {
    if (status === "removed" || status === "deleted") return false;
    const stem = path.replace(/\.(?:test|spec)\.[cm]?[jt]sx?$/, "");
    return stem !== path && (stem === dir + name || stem === dir + "__tests__/" + name);
  });
  if (candidates.length === 1) return candidates[0];
}

export function sourceUrl(review: Review, file: ChangedFile, line?: number) {
  const deleted = ["removed", "deleted"].includes(file.status);
  const sha = deleted ? review.base : review.head;
  return (
    "https://github.com/" +
    review.repo +
    "/blob/" +
    sha +
    "/" +
    file.path.split("/").map(encodeURIComponent).join("/") +
    (line ? "#L" + line : "")
  );
}

export function draftReview(review: Review): string {
  const lines = [
    "## Review of " + review.repo + "#" + review.number,
    "",
    "Revision `" + review.head + "` · Base `" + review.base + "`",
    "",
    "Decisions recorded for " +
      review.decisions.length +
      " of " +
      review.questions.length +
      " review items.",
  ];
  if (review.totalFiles && review.totalFiles > review.files.length) {
    lines.push(
      "File list includes " + review.files.length + " of " + review.totalFiles + " changed files.",
    );
  }
  const questions = new Map(review.questions.map((q) => [q.id, q]));
  const files = new Map(review.files.map((f) => [f.path, f]));
  for (const outcome of ["Needs changes", "Needs evidence", "Inspected"]) {
    const group = review.decisions.filter((d) => d.outcome === outcome);
    if (!group.length) continue;
    lines.push("", "### " + outcome);
    for (const d of group) {
      const q = questions.get(d.question);
      if (!q) continue;
      const f = files.get(q.source);
      lines.push(
        "",
        q.label + (f ? " · [Source](" + sourceUrl(review, f, q.sourceLine) + ")" : ""),
      );
      if (d.note.trim()) lines.push("", d.note.trim());
      const test = q.test ? files.get(q.test) : undefined;
      if (test) lines.push("", "[Supporting test](" + sourceUrl(review, test, q.testLine) + ")");
    }
  }
  return lines.join("\n");
}

export function nextPendingIndex(questions: Question[], decided: Set<string>, after: number) {
  for (let offset = 1; offset <= questions.length; offset++) {
    const index = (after + offset) % questions.length;
    if (!decided.has(questions[index].id)) return index;
  }
  return -1;
}
