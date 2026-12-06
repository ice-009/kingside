import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { Board } from "./Board.tsx";

/**
 * A story is a named, frozen set of props: here, a position. `Board` draws whatever FEN it is
 * given and never validates chess rules (the app passes `dests`), so each state below is data.
 */
const meta = {
  title: "Board/Board",
  component: Board,
  args: {
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    orientation: "white",
    pieceSet: "piece-set-cburnett",
    boardTheme: "board-theme-green",
  },
  argTypes: {
    orientation: { control: "inline-radio", options: ["white", "black"] },
    boardTheme: { control: "inline-radio", options: ["board-theme-green", "board-theme-blue"] },
  },
  // The board is fluid: it fills its container, so the container sets the size.
  decorators: [
    (Story) => (
      <div style={{ width: "min(100%, 28rem)", margin: "var(--space-4)" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Board>;
export default meta;

type Story = StoryObj<typeof meta>;

/** Chessground renders one `<piece>` element per piece, so counting them proves the FEN drew. */
async function expectPieces(canvasElement: HTMLElement, count: number) {
  const pieces = canvasElement.querySelectorAll("cg-board > piece");
  await expect(pieces.length).toBe(count);
}

export const StartPosition: Story = {
  play: async ({ canvasElement }) => expectPieces(canvasElement, 32),
};

/** Last move highlighted (f3 and d4 squares) after 1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4. */
export const MidGameWithLastMove: Story = {
  args: {
    fen: "rnbqkbnr/pp2pppp/3p4/8/3NP3/8/PPP2PPP/RNBQKB1R b KQkq - 0 4",
    lastMove: ["f3", "d4"],
  },
  play: async ({ canvasElement }) => expectPieces(canvasElement, 30),
};

/** The king's square gets the check highlight (after 4.Qxf7+, black to move). */
export const Check: Story = {
  args: {
    fen: "r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4",
    check: "e8",
    lastMove: ["h5", "f7"],
  },
};

export const DarkTheme: Story = { globals: { theme: "dark" } };

export const FlippedForBlack: Story = {
  args: { orientation: "black" },
};

/** `readOnly` is for replays and review: nothing can be dragged or selected. */
export const ReadOnly: Story = {
  args: {
    fen: "rnbqkbnr/pp2pppp/3p4/8/3NP3/8/PPP2PPP/RNBQKB1R b KQkq - 0 4",
    readOnly: true,
  },
};

/** A move is allowed only if it is in `dests`; `onMove` receives the move and its SAN. */
export const PlayableOpening: Story = {
  args: {
    movable: "white",
    dests: new Map([
      ["e2", ["e3", "e4"]],
      ["g1", ["f3", "h3"]],
    ]),
    onMove: fn(),
  },
};

export const BlueTheme: Story = {
  args: { boardTheme: "board-theme-blue", coordinates: "outside" },
};

/** `mini` is size-locked with no input: thumbnails in game lists. */
export const Mini: Story = {
  args: { size: "mini" },
  decorators: [
    (Story) => (
      <div style={{ width: "10rem", margin: "var(--space-4)" }}>
        <Story />
      </div>
    ),
  ],
};
