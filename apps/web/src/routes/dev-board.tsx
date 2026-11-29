import {
  Board,
  type BoardCoordinates,
  boardThemes,
  defaultBoardTheme,
  fenToBoardState,
} from "@kingside/ui";
import { useState } from "react";

// Developer page for the Board component (#224). It is only routed in dev builds
// (see router.tsx), so it is not shipped to users.

interface Step {
  label: string;
  fen: string;
  lastMove?: [string, string];
}

const STEPS: Step[] = [
  { label: "Start", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" },
  {
    label: "1.e4",
    fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    lastMove: ["e2", "e4"],
  },
  {
    label: "1...f5",
    fen: "rnbqkbnr/ppppp1pp/8/5p2/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
    lastMove: ["f7", "f5"],
  },
  {
    label: "2.Qh5+ (check)",
    fen: "rnbqkbnr/ppppp1pp/8/5p1Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2",
    lastMove: ["d1", "h5"],
  },
  {
    label: "Chess960",
    fen: "bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9",
  },
];

const PIECE_SETS = ["piece-set-cburnett"];

export function Component() {
  const [step, setStep] = useState(0);
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [coordinates, setCoordinates] = useState<BoardCoordinates>("inside");
  const [theme, setTheme] = useState(defaultBoardTheme);
  const [pieceSet, setPieceSet] = useState(PIECE_SETS[0] as string);
  const [animation, setAnimation] = useState(true);

  const current = STEPS[step] as Step;
  const { check } = fenToBoardState(current.fen);

  return (
    <section>
      <h1>Board (dev)</h1>
      <p className="muted">Developer page for the Board component. Not part of the product.</p>
      <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", margin: "1rem 0" }}>
        <button type="button" onClick={() => setStep((s) => Math.max(0, s - 1))}>
          Previous
        </button>
        <button type="button" onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
          Next
        </button>
        <button
          type="button"
          onClick={() => setOrientation((o) => (o === "white" ? "black" : "white"))}
        >
          Flip
        </button>
        <label>
          Theme{" "}
          <select value={theme} onChange={(e) => setTheme(e.target.value)}>
            {Object.keys(boardThemes).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Pieces{" "}
          <select value={pieceSet} onChange={(e) => setPieceSet(e.target.value)}>
            {PIECE_SETS.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Coordinates{" "}
          <select
            value={coordinates}
            onChange={(e) => setCoordinates(e.target.value as BoardCoordinates)}
          >
            <option>inside</option>
            <option>outside</option>
            <option>hidden</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={animation}
            onChange={(e) => setAnimation(e.target.checked)}
          />{" "}
          Animation
        </label>
      </div>
      <p data-testid="step-label">{current.label}</p>
      <div style={{ maxWidth: "min(100%, 560px)" }}>
        <Board
          fen={current.fen}
          orientation={orientation}
          {...(current.lastMove ? { lastMove: current.lastMove } : {})}
          {...(check ? { check } : {})}
          coordinates={coordinates}
          animation={animation}
          pieceSet={pieceSet}
          boardTheme={`board-theme-${theme}`}
        />
      </div>

      <h2>100 mini boards</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
        {Array.from({ length: 100 }, (_, i) => (
          <Board
            key={i}
            size="mini"
            fen={(STEPS[i % STEPS.length] as Step).fen}
            orientation={i % 2 === 0 ? "white" : "black"}
            pieceSet={pieceSet}
            boardTheme={`board-theme-${theme}`}
          />
        ))}
      </div>
    </section>
  );
}
