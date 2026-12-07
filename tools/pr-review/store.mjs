import { DatabaseSync } from "node:sqlite";

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS snapshots (
      id TEXT PRIMARY KEY, pr TEXT NOT NULL, content TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS decisions (
      revision TEXT NOT NULL, question TEXT NOT NULL, outcome TEXT NOT NULL,
      note TEXT NOT NULL, PRIMARY KEY (revision, question)
    );
  `);
  function add(snapshot) {
    const pr = snapshot.repo.toLowerCase() + "/" + snapshot.number;
    const id = pr + "/" + snapshot.base + "/" + snapshot.head;
    db.prepare("INSERT OR IGNORE INTO snapshots VALUES (?, ?, ?)").run(
      id,
      pr,
      JSON.stringify(snapshot),
    );
    return id;
  }
  function list() {
    return db
      .prepare("SELECT id,content FROM snapshots ORDER BY rowid DESC")
      .all()
      .map((row) => {
        const { repo, number, title, base, head } = JSON.parse(row.content);
        return { id: row.id, repo, number, title, base, head };
      });
  }
  function read(id) {
    const row = db.prepare("SELECT pr,content FROM snapshots WHERE id=?").get(id);
    if (!row) return null;
    const snapshot = JSON.parse(row.content);
    const decisions = db
      .prepare("SELECT question,outcome,note FROM decisions WHERE revision=?")
      .all(id);
    const prior = db
      .prepare(
        `SELECT d.question,d.outcome,d.note,s.id AS revision
      FROM decisions d JOIN snapshots s ON s.id=d.revision
      WHERE s.pr=? AND s.rowid < (SELECT rowid FROM snapshots WHERE id=?) ORDER BY s.rowid DESC`,
      )
      .all(row.pr, id);
    return { ...snapshot, id, decisions, prior };
  }
  function decide(id, question, outcome, note) {
    const snapshot = read(id);
    if (!snapshot || !snapshot.questions.some((q) => q.id === question))
      throw Error("Unknown review question.");
    if (!["Inspected", "Needs evidence", "Needs changes"].includes(outcome))
      throw Error("Choose a review decision.");
    if (typeof note !== "string" || note.length > 4000)
      throw Error("Notes can contain up to 4,000 characters.");
    db.prepare(
      `INSERT INTO decisions VALUES (?,?,?,?) ON CONFLICT(revision,question)
      DO UPDATE SET outcome=excluded.outcome,note=excluded.note`,
    ).run(id, question, outcome, note);
  }
  return { add, list, read, decide, close: () => db.close() };
}
