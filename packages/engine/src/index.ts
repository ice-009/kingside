/** Platform-agnostic UCI engine interface, protocol layer and shared transport abstraction. */
export const packageName = "@kingside/engine";

export { EngineError, type EngineErrorCode } from "./errors.ts";
export {
  CP_CEILING,
  compareEvals,
  cpToWinPercent,
  displayEval,
  type Eval,
  evalForSide,
  flipEval,
  gradedWinPercent,
  mateToCp,
  normaliseScore,
  WIN_PERCENT_SLOPE,
  winPercent,
} from "./eval/index.ts";
export { type PvError, type PvResult, pvToMoves } from "./pv.ts";
export { LineSplitter, type Transport, type Unsubscribe } from "./transport.ts";
export {
  type AbortSignalLike,
  type Analysis,
  type AnalysisInfo,
  type AnalysisLimits,
  type AnalysisRequest,
  type AnalysisResult,
  type Engine,
  type EngineCapabilities,
  type EngineOptionSpec,
  type InitOptions,
  MAX_BUFFERED_INFOS,
  type OptionValue,
  type Score,
  type ScoreBound,
  type Wdl,
} from "./types.ts";
export {
  goCommand,
  IS_READY,
  NEW_GAME,
  parseInfo,
  parseLine,
  positionCommand,
  QUIT,
  STOP,
  setOptionCommand,
  toAnalysisInfo,
  UCI,
  type UciInfo,
  type UciMessage,
} from "./uci.ts";
export { UciEngine, type UciEngineOptions } from "./uci-engine.ts";
