// Reference node counts for the perft tests and the deep-perft script. Data only.
//
// Standard positions: Chess Programming Wiki, "Perft Results"
//   https://www.chessprogramming.org/Perft_Results
// (positions 1 to 6; position 4 also appears there mirrored).
//
// Chess960 positions: Chess Programming Wiki, "Chess960 Perft Results"
//   https://www.chessprogramming.org/Chess960_Perft_Results
// 960 positions created by Andrew Grant for the Ethereal engine (each of the 960 start
// positions with 8 random moves played), counts to depth 6. We keep depths 1 to 5. FENs are in
// Shredder-FEN, which `parseFen` reads. We use 16 of the 960 (the first twelve plus #18, which has
// an en passant square, and #21, #27, #33, which have lost castling rights or have a king on the
// back rank away from the corner).

export interface PerftCase {
  readonly name: string;
  readonly fen: string;
  /** `nodes[d - 1]` is the leaf count at depth d. */
  readonly nodes: readonly number[];
  /** Deepest depth run by the fast test suite (the rest runs only in `perft:deep`). */
  readonly fastDepth: number;
}

export const STANDARD_PERFT: readonly PerftCase[] = [
  {
    name: "start position",
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    nodes: [20, 400, 8902, 197281, 4865609, 119060324],
    fastDepth: 5,
  },
  {
    name: "kiwipete (position 2)",
    fen: "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
    nodes: [48, 2039, 97862, 4085603, 193690690],
    fastDepth: 4,
  },
  {
    name: "position 3 (rook endgame, en passant pins)",
    fen: "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1",
    nodes: [14, 191, 2812, 43238, 674624, 11030083],
    fastDepth: 5,
  },
  {
    name: "position 4 (promotions, castling into check)",
    fen: "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1",
    nodes: [6, 264, 9467, 422333, 15833292],
    fastDepth: 4,
  },
  {
    name: "position 4 mirrored",
    fen: "r2q1rk1/pP1p2pp/Q4n2/bbp1p3/Np6/1B3NBn/pPPP1PPP/R3K2R b KQ - 0 1",
    nodes: [6, 264, 9467, 422333, 15833292],
    fastDepth: 4,
  },
  {
    name: "position 5",
    fen: "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8",
    nodes: [44, 1486, 62379, 2103487, 89941194],
    fastDepth: 4,
  },
  {
    name: "position 6",
    fen: "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10",
    nodes: [46, 2079, 89890, 3894594, 164075551],
    fastDepth: 4,
  },
];

export const CHESS960_PERFT: readonly PerftCase[] = [
  {
    name: "Ethereal 960 #1",
    fen: "bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9",
    nodes: [21, 528, 12189, 326672, 8146062],
    fastDepth: 4,
  },
  {
    name: "Ethereal 960 #2",
    fen: "2nnrbkr/p1qppppp/8/1ppb4/6PP/3PP3/PPP2P2/BQNNRBKR w HEhe - 1 9",
    nodes: [21, 807, 18002, 667366, 16253601],
    fastDepth: 3,
  },
  {
    name: "Ethereal 960 #3",
    fen: "b1q1rrkb/pppppppp/3nn3/8/P7/1PPP4/4PPPP/BQNNRKRB w GE - 1 9",
    nodes: [20, 479, 10471, 273318, 6417013],
    fastDepth: 4,
  },
  {
    name: "Ethereal 960 #4",
    fen: "qbbnnrkr/2pp2pp/p7/1p2pp2/8/P3PP2/1PPP1KPP/QBBNNR1R w hf - 0 9",
    nodes: [22, 593, 13440, 382958, 9183776],
    fastDepth: 4,
  },
  {
    name: "Ethereal 960 #5",
    fen: "1nbbnrkr/p1p1ppp1/3p4/1p3P1p/3Pq2P/8/PPP1P1P1/QNBBNRKR w HFhf - 0 9",
    nodes: [28, 1120, 31058, 1171749, 34030312],
    fastDepth: 3,
  },
  {
    name: "Ethereal 960 #6",
    fen: "qnbnr1kr/ppp1b1pp/4p3/3p1p2/8/2NPP3/PPP1BPPP/QNB1R1KR w HEhe - 1 9",
    nodes: [29, 899, 26578, 824055, 24851983],
    fastDepth: 3,
  },
  {
    name: "Ethereal 960 #7",
    fen: "q1bnrkr1/ppppp2p/2n2p2/4b1p1/2NP4/8/PPP1PPPP/QNB1RRKB w ge - 1 9",
    nodes: [30, 860, 24566, 732757, 21093346],
    fastDepth: 4,
  },
  {
    name: "Ethereal 960 #8",
    fen: "qbn1brkr/ppp1p1p1/2n4p/3p1p2/P7/6PP/QPPPPP2/1BNNBRKR w HFhf - 0 9",
    nodes: [25, 635, 17054, 465806, 13203304],
    fastDepth: 3,
  },
  {
    name: "Ethereal 960 #9",
    fen: "qnnbbrkr/1p2ppp1/2pp3p/p7/1P5P/2NP4/P1P1PPP1/Q1NBBRKR w HFhf - 0 9",
    nodes: [24, 572, 15243, 384260, 11110203],
    fastDepth: 3,
  },
  {
    name: "Ethereal 960 #10",
    fen: "qn1rbbkr/ppp2p1p/1n1pp1p1/8/3P4/P6P/1PP1PPPK/QNNRBB1R w hd - 2 9",
    nodes: [28, 811, 23175, 679699, 19836606],
    fastDepth: 3,
  },
  {
    name: "Ethereal 960 #11",
    fen: "qnr1bkrb/pppp2pp/3np3/5p2/8/P2P2P1/NPP1PP1P/QN1RBKRB w GDg - 3 9",
    nodes: [33, 823, 26895, 713420, 23114629],
    fastDepth: 3,
  },
  {
    name: "Ethereal 960 #12",
    fen: "qb1nrkbr/1pppp1p1/1n3p2/p1B4p/8/3P1P1P/PPP1P1P1/QBNNRK1R w HEhe - 0 9",
    nodes: [31, 855, 25620, 735703, 21796206],
    fastDepth: 3,
  },
  {
    name: "Ethereal 960 #18",
    fen: "bnqnrbkr/1pp2pp1/p7/3pP2p/4P1P1/8/PPPP3P/BNQNRBKR w HEhe d6 0 9",
    nodes: [31, 984, 28677, 962591, 29032175],
    fastDepth: 3,
  },
  {
    name: "Ethereal 960 #21",
    fen: "n1bb1rkr/qpnppppp/2p5/p7/P1P5/5P2/1P1PPRPP/NQBBN1KR w Hhf - 1 9",
    nodes: [27, 697, 18724, 505089, 14226907],
    fastDepth: 3,
  },
  {
    name: "Ethereal 960 #27",
    fen: "nqn2krb/p1prpppp/1pbp4/7P/5P2/8/PPPPPKP1/NQNRB1RB w g - 3 9",
    nodes: [21, 461, 10608, 248069, 6194124],
    fastDepth: 3,
  },
  {
    name: "Ethereal 960 #33",
    fen: "bnn1qrkr/pp1ppp1p/2p5/b3Q1p1/8/5P1P/PPPPP1P1/BNNB1RKR w HFhf - 2 9",
    nodes: [44, 920, 35830, 795317, 29742670],
    fastDepth: 3,
  },
];
