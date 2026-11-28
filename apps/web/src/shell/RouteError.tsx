import { isRouteErrorResponse, Link, useRouteError } from "react-router";

/** Route-level error boundary: catches render errors and loader/action throws. */
export function RouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : "Unknown error";
  return (
    <section role="alert">
      <h1>Something went wrong</h1>
      <p className="muted">{message}</p>
      <Link to="/">Back to home</Link>
    </section>
  );
}
