// The companion can run on a different port from the chess app.
const companion = import.meta.env["VITE_PR_REVIEW_URL"] || "http://127.0.0.1:4173";

export function Component() {
  return (
    <section>
      <h1>Pull request review</h1>
      <p>
        Open a GitHub change in the local review workspace, or read the plan for other repositories.
      </p>
      <ul>
        <li>
          <a href={new URL("/", companion).href}>Open review workspace</a>
        </li>
        <li>
          <a href={new URL("/dev/plan", companion).href}>
            Read the product and npm distribution plan
          </a>
        </li>
      </ul>
      <p className="muted">
        Start the companion from the repository root with{" "}
        <code>npm --prefix tools/pr-review run dev</code>.
      </p>
    </section>
  );
}
