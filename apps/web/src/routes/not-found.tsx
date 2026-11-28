import { Link } from "react-router";

export function Component() {
  return (
    <section>
      <h1>Page not found</h1>
      <p className="muted">That address does not match any page.</p>
      <Link to="/">Back to home</Link>
    </section>
  );
}
