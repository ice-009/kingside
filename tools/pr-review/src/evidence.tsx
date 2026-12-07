import { useState } from "react";
import type { Move, Question } from "./types";

const pieces: Record<string, string> = {
  k: "♚",
  q: "♛",
  r: "♜",
  b: "♝",
  n: "♞",
  p: "♟",
  K: "♔",
  Q: "♕",
  R: "♖",
  B: "♗",
  N: "♘",
  P: "♙",
};
function Board({ fen, highlight }: { fen: string; highlight?: boolean }) {
  const grid = fen
    .split(" ")[0]
    .replaceAll("/", "")
    .replace(/[1-8]/g, (n) => ".".repeat(Number(n)));
  return (
    <div className="board" role="img" aria-label={"Chessboard. FEN " + fen}>
      {Array.from(grid, (p, i) => {
        const file = i % 8,
          rank = Math.floor(i / 8);
        return (
          <div
            key={`${file}-${rank}`}
            className={[
              (rank + file) % 2 ? "dark" : "light",
              highlight && [7, 56].includes(i) ? "highlight" : "",
            ].join(" ")}
          >
            {file === 0 && <small>{8 - rank}</small>}
            {rank === 7 && <i>{"abcdefgh"[file]}</i>}
            <span>{pieces[p]}</span>
          </div>
        );
      })}
    </div>
  );
}
export function Evidence({ question: q }: { question: Question }) {
  const [trail, setTrail] = useState<Move[]>([]);
  if (q.kind === "file")
    return (
      <div className="empty">
        This revision has a source diff. No recorded behavior example is attached.
      </div>
    );
  if (q.kind === "fen") {
    const p = q.probe;
    const observations = [
      ["Base · strict", p.before],
      ["Head · strict", p.strict],
      ["Head · repair", p.lenient],
    ] as const;
    return (
      <div className="experiment">
        <div>
          <Board fen={p.input} highlight={q.id === "castling"} />
          <div className="caption">
            Input position
            {q.id === "castling" ? " · Missing rooks highlighted" : ""}
          </div>
        </div>
        <div className="observations">
          <h3>Parser results</h3>
          {observations.map(([label, r]) => (
            <div className="result" key={label}>
              <div>{label}</div>
              <code>{r.error || r.output}</code>
              {r.repairs && r.repairs.length > 0 && (
                <small>
                  {r.repairs.length} {r.repairs.length === 1 ? "repair" : "repairs"} recorded
                </small>
              )}
            </div>
          ))}
          <details>
            <summary>Input FEN</summary>
            <code>{p.input}</code>
          </details>
        </div>
      </div>
    );
  }
  const p = q.probe,
    node = trail.at(-1) ?? p.tree;
  return (
    <div className="experiment">
      <div>
        <Board fen={node.fen} />
        <div className="caption">
          {node.san} · Ply {trail.length}
        </div>
      </div>
      <div className="observations">
        <h3>Replay the export</h3>
        <p>
          {p.positions} mainline moves (plies) · {p.nodes} moves including variations
        </p>
        <div className="moves">
          <button
            type="button"
            disabled={!trail.length}
            onClick={() => setTrail(trail.slice(0, -1))}
          >
            ← Back
          </button>
          {node.children.map((c) => (
            <button type="button" key={c.san} onClick={() => setTrail([...trail, c])}>
              {c.san} →
            </button>
          ))}
        </div>
        <p className="muted">
          {trail.map((n) => n.san).join(" ") || "Choose the next move to step through the game."}
        </p>
        <details>
          <summary>Exported PGN</summary>
          <pre>{p.text}</pre>
        </details>
      </div>
    </div>
  );
}
