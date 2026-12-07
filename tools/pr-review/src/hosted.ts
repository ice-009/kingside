import { type DBSchema, openDB } from "idb";
import { importPr } from "../import-pr.mjs";
import fen from "../samples/386.json";
import pgn from "../samples/393.json";
import type { Decision, Review, Summary } from "./types";

type Snapshot = Omit<Review, "id" | "prior" | "decisions">;
const samples = [fen, pgn] as Snapshot[];

interface WorkspaceDB extends DBSchema {
  snapshots: { key: string; value: Snapshot };
  timeline: { key: number; value: Summary };
  decisions: {
    key: [string, string];
    value: Decision & { revision: string };
    indexes: { revision: string };
  };
}

const database = openDB<WorkspaceDB>("kingside-pr-review", 1, {
  upgrade(db) {
    db.createObjectStore("snapshots");
    db.createObjectStore("timeline", { autoIncrement: true });
    db.createObjectStore("decisions", { keyPath: ["revision", "question"] }).createIndex(
      "revision",
      "revision",
    );
  },
});

async function add(snapshot: Snapshot) {
  const { repo, number, title, base, head } = snapshot;
  const id = [repo.toLowerCase(), number, base, head].join("/");
  const tx = (await database).transaction(["snapshots", "timeline"], "readwrite");
  if (!(await tx.objectStore("snapshots").getKey(id))) {
    await tx.objectStore("snapshots").add(snapshot, id);
    await tx.objectStore("timeline").add({ id, repo, number, title, base, head });
  }
  await tx.done;
  return { id };
}

const initialized = (async () => {
  for (const sample of [...samples].reverse()) await add(sample);
})();

async function list() {
  await initialized;
  return (await (await database).getAll("timeline")).reverse();
}

async function publicGitHub(endpoint: string) {
  const response = await fetch("https://api.github.com/" + endpoint, {
    credentials: "omit",
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) {
    if (response.status === 403 || response.status === 429)
      throw Error("GitHub limited this request. Try again later or use the local companion.");
    throw Error(
      "Could not load this public pull request from GitHub (HTTP " + response.status + ").",
    );
  }
  return response.json();
}

export const browserWorkspace = {
  list,
  async read(id: string): Promise<Review> {
    const timeline = await list();
    const db = await database;
    const snapshot = await db.get("snapshots", id);
    if (!snapshot) throw Error("Revision unavailable in this browser.");
    const older = timeline
      .slice(timeline.findIndex((row) => row.id === id) + 1)
      .filter(
        (row) =>
          row.repo.toLowerCase() === snapshot.repo.toLowerCase() && row.number === snapshot.number,
      );
    const decisionsFor = (revision: string) =>
      db.getAllFromIndex("decisions", "revision", revision);
    const [decisions, ...prior] = await Promise.all(
      [id, ...older.map((row) => row.id)].map(decisionsFor),
    );
    return { ...snapshot, id, decisions, prior: prior.flat() };
  },
  async import(url: string) {
    await initialized;
    return add(await importPr(url, samples, publicGitHub));
  },
  async decide(id: string, decision: Decision) {
    await (await database).put("decisions", { ...decision, revision: id });
  },
};
