export type Summary = {
  id: string;
  repo: string;
  number: number;
  title: string;
  head: string;
  base: string;
};
export type ChangedFile = {
  path: string;
  oldPath?: string;
  patch: string;
  added: number;
  removed: number;
  status: string;
};
export type Move = { fen: string; san: string; children: Move[] };
type Result = { output?: string; repairs?: string[]; error?: string };
type QuestionBase = {
  id: string;
  title: string;
  label: string;
  source: string;
  sourceLine?: number;
  test?: string;
  testLine?: number;
};
export type Question = QuestionBase &
  (
    | { kind: "file" }
    | {
        kind: "fen";
        probe: {
          input: string;
          before: Result;
          strict: Result;
          lenient: Result;
        };
      }
    | {
        kind: "pgn";
        probe: {
          tree: Move;
          fixture: string;
          nodes: number;
          positions: number;
          text: string;
        };
      }
  );
export type Decision = {
  question: string;
  outcome: string;
  note: string;
  revision?: string;
};
export type Review = Summary & {
  url: string;
  files: ChangedFile[];
  totalFiles?: number;
  issue?: number;
  questions: Question[];
  decisions: Decision[];
  prior: Decision[];
};
