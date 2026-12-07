import type { ChangedFile } from "./types";

type Row = { text: string; old?: number; next?: number; kind: string };
function rows(patch: string): Row[] {
  let old = 0,
    next = 0,
    started = false;
  const result: Row[] = [];
  for (const text of patch.replace(/\n$/, "").split("\n")) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(text);
    if (h) {
      old = Number(h[1]);
      next = Number(h[2]);
      started = true;
      result.push({ text, kind: "hunk" });
      continue;
    }
    if (!started) continue;
    if (text.startsWith("+")) result.push({ text, next: next++, kind: "add" });
    else if (text.startsWith("-")) result.push({ text, old: old++, kind: "del" });
    else if (text.startsWith(" ")) result.push({ text, old: old++, next: next++, kind: "context" });
    else result.push({ text, kind: "hunk" });
  }
  return result;
}
export function Diff({ file, line }: { file: ChangedFile; line?: number }) {
  const all = rows(file.patch);
  const partial =
    all.length > 0 &&
    (all.filter((row) => row.kind === "add").length < file.added ||
      all.filter((row) => row.kind === "del").length < file.removed);
  const focus = line ? all.findIndex((r) => r.next === line) : -1;
  const view = line && focus >= 0 ? all.slice(Math.max(0, focus - 3), focus + 8) : all;
  return (
    <section className="patch" aria-label={"Diff for " + file.path}>
      {partial && (
        <p className="empty">Partial patch. GitHub reports more changed lines for this file.</p>
      )}
      {view.length ? (
        view.map((r, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: A unified patch has fixed line order within its revision.
          <div key={i} className={"row " + r.kind + (line && r.next === line ? " focus" : "")}>
            <span>{r.old}</span>
            <span>{r.next}</span>
            <code>{r.text}</code>
          </div>
        ))
      ) : (
        <p className="empty">
          No textual patch is available for this file. Open the PR on GitHub to inspect it.
        </p>
      )}
    </section>
  );
}
