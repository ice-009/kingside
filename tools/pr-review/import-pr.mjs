export function parsePr(value) {
  const match =
    /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/([1-9]\d*)(?:\/files)?\/?$/.exec(
      String(value).trim(),
    );
  if (!match || match.slice(1, 3).some((x) => /^\.{1,2}$/.test(x)))
    throw Error("Enter a github.com pull request URL.");
  return { repo: match[1] + "/" + match[2], number: Number(match[3]) };
}

export async function importPr(url, samples, request) {
  const { repo, number } = parsePr(url);
  const endpoint = "repos/" + repo + "/pulls/" + number;
  const pr = await request(endpoint);
  const pinned = samples.find(
    (s) =>
      s.repo.toLowerCase() === repo.toLowerCase() &&
      s.number === number &&
      s.head === pr.head.sha &&
      s.base === pr.base.sha,
  );
  if (pinned) return pinned;
  const files = [];
  for (let page = 1; page <= 30; page++) {
    const batch = await request(endpoint + "/files?per_page=100&page=" + page);
    files.push(
      ...batch.map((f) => ({
        path: f.filename,
        oldPath: f.previous_filename,
        added: f.additions,
        removed: f.deletions,
        status: f.status,
        patch: f.patch ?? "",
      })),
    );
    if (batch.length < 100 || files.length >= pr.changed_files) break;
  }
  const current = await request(endpoint);
  if (current.head.sha !== pr.head.sha || current.base.sha !== pr.base.sha)
    throw Error("The revision changed during import. Import again to load the new diff.");
  return {
    repo,
    number,
    title: pr.title,
    head: pr.head.sha,
    base: pr.base.sha,
    url: pr.html_url,
    files,
    totalFiles: pr.changed_files,
    questions: files.map((f) => ({
      id: "file/" + f.path,
      kind: "file",
      label: f.path,
      title: f.path,
      source: f.path,
    })),
  };
}
