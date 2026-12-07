import { useState } from "react";
import { draftReview } from "./review-tools";
import type { Review } from "./types";

export function Decisions({
  review,
  revisit,
}: {
  review: Review;
  revisit: (index: number) => void;
}) {
  const [showDraft, setShowDraft] = useState(false);
  const [notice, setNotice] = useState("");
  const draft = draftReview(review);
  const remaining = review.questions.length - review.decisions.length;
  const indices = new Map(review.questions.map((q, i) => [q.id, i]));
  async function copy() {
    try {
      await navigator.clipboard.writeText(draft);
      setNotice("Copied. Paste the draft into your GitHub review.");
    } catch {
      setNotice("Select the draft text and copy it manually.");
    }
  }
  return (
    <section className="summary">
      <h2>Review decisions</h2>
      <p>
        {review.decisions.length} recorded · {remaining} to review
      </p>
      <div className="actions">
        {review.decisions.length > 0 && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              setShowDraft(!showDraft);
              setNotice("");
            }}
          >
            {showDraft ? "Close draft" : "Prepare GitHub draft"}
          </button>
        )}
        {remaining > 0 && (
          <button
            type="button"
            className="secondary"
            onClick={() =>
              revisit(
                review.questions.findIndex(
                  (q) => !review.decisions.some((d) => d.question === q.id),
                ),
              )
            }
          >
            Resume review
          </button>
        )}
      </div>
      {showDraft && (
        <div className="draft">
          <label htmlFor="draft-text">Markdown for GitHub</label>
          <textarea id="draft-text" readOnly value={draft} rows={10} />
          <div className="actions">
            <button type="button" className="primary" onClick={copy}>
              Copy draft
            </button>
            <a href={review.url + "/files"} target="_blank" rel="noreferrer">
              Open GitHub review ↗
            </a>
            <span role="status">{notice}</span>
          </div>
        </div>
      )}
      {review.decisions.map((d) => {
        const i = indices.get(d.question);
        if (i === undefined) return null;
        return (
          <article key={d.question}>
            <strong>{review.questions[i].label}</strong>
            <p>{d.outcome}</p>
            {d.note && <blockquote>{d.note}</blockquote>}
            <button type="button" className="secondary" onClick={() => revisit(i)}>
              Revisit item
            </button>
          </article>
        );
      })}
    </section>
  );
}
