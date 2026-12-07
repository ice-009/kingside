import type React from "react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { hosted, workspace } from "./client";
import { Decisions } from "./decisions";
import { Diff } from "./diff";
import { Evidence } from "./evidence";
import { nextPendingIndex, relatedTest, sourceUrl } from "./review-tools";
import type { ChangedFile, Decision, Question, Review, Summary } from "./types";
import "./style.css";

const outcomes = ["Inspected", "Needs evidence", "Needs changes"];
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
function DecisionForm({
  review,
  q,
  onSave,
  advance,
  hasNext,
}: {
  review: Review;
  q: Question;
  onSave: (d: Decision) => void;
  advance: () => void;
  hasNext: boolean;
}) {
  const current = review.decisions.find((d) => d.question === q.id);
  const [outcome, setOutcome] = useState(current?.outcome || "Inspected");
  const [note, setNote] = useState(current?.note || "");
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState("");
  const history = review.prior.find((d) => d.question === q.id);
  async function save(continueReview = false) {
    setBusy(true);
    try {
      await workspace.decide(review.id, { question: q.id, outcome, note });
      onSave({ question: q.id, outcome, note });
      setStatus("Saved locally.");
      if (continueReview) advance();
    } catch (e) {
      setStatus(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="decision">
      <h3>Your decision</h3>
      {history && (
        <details>
          <summary>Prior decision at {history.revision?.split("/").at(-1)?.slice(0, 7)}</summary>
          <p>
            {history.outcome} {history.note}
          </p>
        </details>
      )}
      <label>
        Outcome
        <select
          value={outcome}
          onChange={(e) => {
            setOutcome(e.target.value);
            setStatus("");
          }}
        >
          {outcomes.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
      <label>
        Review note
        <textarea
          maxLength={4000}
          placeholder="What did you verify?"
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            setStatus("");
          }}
        />
      </label>
      <div className="actions">
        <button type="button" className="primary" disabled={busy} onClick={() => save()}>
          Save decision
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={() => save(true)}>
          {hasNext ? "Save and continue" : "Save and view decisions"}
        </button>
        <span role="status">{status}</span>
      </div>
    </section>
  );
}
function Source({ review, file, line }: { review: Review; file: ChangedFile; line?: number }) {
  return (
    <section className="source">
      <header>
        <strong>{file.path}</strong>
        <a target="_blank" rel="noreferrer" href={sourceUrl(review, file, line)}>
          Open source ↗
        </a>
      </header>
      <Diff file={file} line={line} />
    </section>
  );
}
function Workspace({ review: initial }: { review: Review }) {
  const [review, setReview] = useState(initial);
  const [tab, setTab] = useState("Review"),
    [index, setIndex] = useState(0),
    [fileIndex, setFileIndex] = useState(0);
  const q = review.questions[index],
    file = review.files[fileIndex];
  const total = review.totalFiles ?? review.files.length,
    count = review.decisions.length;
  function saved(d: Decision) {
    setReview((r) => ({
      ...r,
      decisions: [...r.decisions.filter((x) => x.question !== d.question), d],
    }));
  }
  const source = review.files.find((f) => f.path === q?.source),
    test = q?.test
      ? review.files.find((f) => f.path === q.test)
      : q?.kind === "file"
        ? relatedTest(q.source, review.files)
        : undefined;
  const nextIndex = nextPendingIndex(
    review.questions,
    new Set([...review.decisions.map((d) => d.question), q?.id]),
    index,
  );
  function revisit(i: number) {
    setIndex(i);
    setTab("Review");
  }

  const stats = review.files.reduce((a, f) => [a[0] + f.added, a[1] + f.removed], [0, 0]);
  return (
    <>
      <div className="crumb">
        {review.repo} <b>/</b> Pull request #{review.number}
      </div>
      <div className="titleline">
        <h1>{review.title.replace(/^[\w-]+(?:\([^)]+\))?!?:\s*/, "")}</h1>
        <a href={review.url} target="_blank" rel="noreferrer">
          GitHub ↗
        </a>
      </div>
      <div className="meta">
        <code>{review.head.slice(0, 7)}</code>
        <span>{total} changed files</span>
        <span className="plus">+{stats[0].toLocaleString()}</span>
        <span className="minus">−{stats[1].toLocaleString()}</span>
      </div>
      <div className="tabs">
        {["Review", "Files", "Decisions"].map((t) => (
          <button type="button" aria-pressed={tab === t} key={t} onClick={() => setTab(t)}>
            {t} {t === "Files" && <small>{total}</small>}
            {t === "Decisions" && <small>{count}</small>}
          </button>
        ))}
      </div>
      {review.files.length < total && (
        <p role="status">
          Loaded {review.files.length} of {total} files. The complete file list is available on
          GitHub.
        </p>
      )}
      {tab === "Decisions" ? (
        <Decisions review={review} revisit={revisit} />
      ) : (
        <div className="workgrid">
          <aside>
            <h3>
              {tab === "Files"
                ? "Changed files"
                : q?.kind === "file"
                  ? "File review"
                  : "Review questions"}
            </h3>
            {tab === "Review" && (
              <div className="progress">
                <span
                  style={{
                    width: (count / Math.max(1, review.questions.length)) * 100 + "%",
                  }}
                />
              </div>
            )}
            {tab === "Files"
              ? review.files.map((f, i) => (
                  <button
                    type="button"
                    key={f.path}
                    className={i === fileIndex ? "active" : ""}
                    onClick={() => setFileIndex(i)}
                  >
                    {f.path}
                  </button>
                ))
              : review.questions.map((item, i) => (
                  <button
                    type="button"
                    key={item.id}
                    className={i === index ? "active" : ""}
                    onClick={() => setIndex(i)}
                  >
                    <span>{item.label}</span>
                    <small>
                      {review.decisions.find((d) => d.question === item.id)?.outcome || "To review"}
                    </small>
                  </button>
                ))}
          </aside>
          <main>
            {tab === "Files" ? (
              file && <Source review={review} file={file} />
            ) : q ? (
              <>
                <div className="qmeta">
                  {q.kind === "file" ? "File review" : "Behavior review"}{" "}
                  <span>
                    {index + 1} / {review.questions.length}
                  </span>
                </div>
                <h2>{q.title}</h2>
                <Evidence key={q.id} question={q} />
                {q.kind !== "file" && (
                  <p className="provenance">
                    Recorded local run · <code>{review.head.slice(0, 7)}</code>
                    {review.issue && (
                      <>
                        {" "}
                        ·{" "}
                        <a
                          href={"https://github.com/" + review.repo + "/issues/" + review.issue}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Issue #{review.issue} ↗
                        </a>
                      </>
                    )}
                  </p>
                )}
                <h3>Implementation</h3>
                {source && <Source review={review} file={source} line={q.sourceLine} />}
                {test && (
                  <details className="tests">
                    <summary>
                      {q.kind === "file"
                        ? "Related changed test · filename match"
                        : "Supporting test"}
                    </summary>
                    <Source review={review} file={test} line={q.testLine} />
                  </details>
                )}
                <DecisionForm
                  key={q.id}
                  review={review}
                  q={q}
                  onSave={saved}
                  hasNext={nextIndex >= 0}
                  advance={() => (nextIndex >= 0 ? revisit(nextIndex) : setTab("Decisions"))}
                />
              </>
            ) : (
              <p>No changed files in this revision.</p>
            )}
          </main>
        </div>
      )}
    </>
  );
}
function App() {
  const [list, setList] = useState<Summary[]>([]),
    [id, setId] = useState(""),
    [review, setReview] = useState<Review | null>(null);
  const [link, setLink] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    workspace
      .list()
      .then((items) => {
        setList(items);
        const pinned = new URLSearchParams(location.search).get("revision");
        setId(items.find((x) => x.id === pinned)?.id || items[0]?.id || "");
      })
      .catch((e) => setError(message(e)));
  }, []);
  useEffect(() => {
    if (!id) return;
    let active = true;
    setReview(null);
    history.replaceState(null, "", "?revision=" + encodeURIComponent(id));
    workspace
      .read(id)
      .then((r) => {
        if (active) setReview(r);
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
    };
  }, [id]);
  async function open(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await workspace.import(link);
      setList(await workspace.list());
      setId(r.id);
      setLink("");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="top">
        <div className="brand">
          <span className="mark">♞</span> Kingside <b>Review</b>
        </div>
        <form onSubmit={open}>
          <input
            aria-label="GitHub pull request URL"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder={
              hosted ? "Paste a public GitHub PR URL" : "Paste a GitHub pull request URL"
            }
            required
          />
          <button type="submit" disabled={busy}>
            {busy ? "Opening…" : "Open PR ↗"}
          </button>
        </form>
      </header>
      <div className="shell">
        <div className="switch">
          <label htmlFor="saved">{hosted ? "This browser’s workspace" : "Local workspace"}</label>
          <select
            id="saved"
            value={id}
            onChange={(e) => {
              setError("");
              setId(e.target.value);
            }}
          >
            {list.map((r) => (
              <option key={r.id} value={r.id}>
                {r.repo} #{r.number} · {r.head.slice(0, 7)}
              </option>
            ))}
          </select>
        </div>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        {review ? <Workspace key={review.id} review={review} /> : !error && <p>Loading review…</p>}
      </div>
    </>
  );
}
const root = document.getElementById("root");
if (!root) throw new Error("The review workspace needs a root element.");
createRoot(root).render(<App />);
