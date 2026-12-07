import type { Decision, Review, Summary } from "./types";

async function localApi<T>(path: string, payload?: unknown): Promise<T> {
  const res = await fetch(
    "/api/" + path,
    payload === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Request failed.");
  return data;
}
const localWorkspace = {
  list: () => localApi<Summary[]>("reviews"),
  read: (id: string) => localApi<Review>("review?id=" + encodeURIComponent(id)),
  import: (url: string) => localApi<{ id: string }>("import", { url }),
  decide: (id: string, decision: Decision) => localApi("decision", { id, ...decision }),
};

export const hosted = import.meta.env.MODE === "hosted";
export const workspace: typeof localWorkspace = hosted
  ? (await import("./hosted")).browserWorkspace
  : localWorkspace;
