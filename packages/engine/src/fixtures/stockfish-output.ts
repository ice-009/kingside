/**
 * Lines captured from Stockfish 17 (native and the WASM build print the same protocol). They are
 * kept verbatim, including oddities, so parser tests run against what engines really say.
 */
export const STOCKFISH_HANDSHAKE: readonly string[] = [
  "id name Stockfish 17",
  "id author the Stockfish developers (see AUTHORS file)",
  "",
  "option name Debug Log File type string default <empty>",
  "option name NumaPolicy type string default auto",
  "option name Threads type spin default 1 min 1 max 1024",
  "option name Hash type spin default 16 min 1 max 33554432",
  "option name Clear Hash type button",
  "option name Ponder type check default false",
  "option name MultiPV type spin default 1 min 1 max 256",
  "option name Skill Level type spin default 20 min 0 max 20",
  "option name Move Overhead type spin default 10 min 0 max 5000",
  "option name nodestime type spin default 0 min 0 max 10000",
  "option name UCI_Chess960 type check default false",
  "option name UCI_AnalyseMode type check default false",
  "option name UCI_LimitStrength type check default false",
  "option name UCI_Elo type spin default 1320 min 1320 max 3190",
  "option name UCI_ShowWDL type check default false",
  "option name SyzygyPath type string default <empty>",
  "option name SyzygyProbeDepth type spin default 1 min 1 max 100",
  "option name Syzygy50MoveRule type check default true",
  "option name SyzygyProbeLimit type spin default 7 min 0 max 7",
  "option name EvalFile type string default nn-1111cefa1111.nnue",
  "uciok",
];

/** A `go depth 6 multipv 2` from the start position, as printed. */
export const STOCKFISH_SEARCH: readonly string[] = [
  "info string NNUE evaluation using nn-1111cefa1111.nnue (6MiB, (22528, 128, 15, 32, 1))",
  "info depth 1 seldepth 1 multipv 1 score cp 18 nodes 20 nps 20000 hashfull 0 tbhits 0 time 1 pv e2e4",
  "info depth 1 seldepth 1 multipv 2 score cp -11 nodes 20 nps 20000 hashfull 0 tbhits 0 time 1 pv d2d4",
  "info depth 2 seldepth 2 multipv 1 score cp 38 nodes 86 nps 86000 hashfull 0 tbhits 0 time 1 pv e2e4 e7e5",
  "info depth 2 seldepth 2 multipv 2 score cp 31 nodes 86 nps 86000 hashfull 0 tbhits 0 time 1 pv d2d4 d7d5",
  "info depth 6 seldepth 9 multipv 1 score cp 41 nodes 3482 nps 1161000 hashfull 1 tbhits 0 time 3 pv e2e4 e7e5 g1f3 b8c6 f1b5 g8f6",
  "info depth 6 seldepth 8 multipv 2 score cp 33 nodes 3482 nps 1161000 hashfull 1 tbhits 0 time 3 pv d2d4 g8f6 c2c4 e7e6 b1c3 f8b4",
  "bestmove e2e4 ponder e7e5",
];

export const LINES = {
  cp: "info depth 20 seldepth 28 multipv 1 score cp 33 nodes 1524376 nps 1301261 hashfull 441 tbhits 0 time 1171 pv e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6e4",
  negativeCp:
    "info depth 14 seldepth 22 multipv 1 score cp -127 nodes 402313 nps 1190000 hashfull 120 tbhits 0 time 338 pv d7d5 e4d5",
  mate: "info depth 18 seldepth 4 multipv 1 score mate 3 nodes 5519 nps 1103800 hashfull 0 tbhits 0 time 5 pv d1h5 g7g6 h5f7 e8d8 f7f8",
  matedIn:
    "info depth 12 seldepth 3 multipv 1 score mate -2 nodes 1210 nps 605000 hashfull 0 tbhits 0 time 2 pv a7a6 h5f7",
  lowerbound:
    "info depth 19 seldepth 27 multipv 1 score cp 52 lowerbound nodes 987654 nps 1250000 hashfull 300 tbhits 0 time 790 pv e2e4",
  upperbound:
    "info depth 19 seldepth 27 multipv 2 score cp -8 upperbound nodes 987700 nps 1250000 hashfull 300 tbhits 0 time 791 pv d2d4",
  wdl: "info depth 15 seldepth 21 multipv 1 score cp 24 wdl 120 780 100 nodes 150000 nps 1000000 hashfull 50 tbhits 0 time 150 pv c2c4 e7e5",
  currmove: "info depth 12 currmove g1f3 currmovenumber 2",
  hashfullOnly: "info depth 20 currmove e2e4 currmovenumber 1",
  string: "info string NNUE evaluation using nn-1111cefa1111.nnue (6MiB, (22528, 128, 15, 32, 1))",
  noPv: "info depth 0 score mate 0",
  bestmove: "bestmove e2e4 ponder e7e5",
  bestmoveNoPonder: "bestmove g1f3",
  bestmoveNone: "bestmove (none)",
  bestmoveZero: "bestmove 0000",
  promotion:
    "info depth 9 seldepth 11 multipv 1 score cp 900 nodes 2000 nps 1000000 time 2 pv e7e8q h8h7",
} as const;
