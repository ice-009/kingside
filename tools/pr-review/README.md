# Kingside Review

A local pull request review companion. It opens with two offline examples from Kingside, the FEN parser (#386) and the PGN writer (#393). Each contains a pinned diff and recorded observations. Select a question to inspect the board or replay a game and its available variations. Open **Files** for the unified patch, or save an outcome and note under **Your decision**.

## Hosted portal

The Vercel project builds `tools/pr-review` with `npm ci` and `npm run build:hosted` and serves `dist`. Open a public GitHub PR or select a bundled example. The hosted portal fetches public GitHub data from the visitor’s browser. Imported revisions and notes persist in IndexedDB for that browser and origin. Use the local companion for private PRs through your own GitHub CLI login.

## Run

Use Node.js 24 or newer. From this directory run:

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:4173>. For a production build use `npm run build` followed by `npm start`. Run the regression tests with `npm test`.

## Developer links

With the companion running, open `/dev/pr-review` in the Kingside web dev server. This unlisted developer page links to the workspace and its product plan. If the companion uses a custom port, set `VITE_PR_REVIEW_URL` to its origin when starting the web dev server. The companion serves the current plan directly at <http://127.0.0.1:4173/dev/plan>.

## Finish a review

Use **Save and continue** to record the current decision and jump to the next unanswered question. In **Decisions**, revisit any item or select **Prepare GitHub draft**. The draft includes recorded decisions, notes, source links and a count of reviewed items for the selected revision. Use **Copy draft** and open GitHub to submit it yourself.

For an imported JS or TS file, the review shows a related changed test when exactly one adjacent or `__tests__` file matches its basename with a `.test` or `.spec` suffix. This is a source reference. Execution evidence for ordinary imports is a planned milestone.

## GitHub imports and storage

Paste a github.com pull request URL to load its current revision through an authenticated GitHub CLI (`gh auth login`). Imported PRs open in a file-by-file review. Each saved decision belongs to one base/head pair. Select an older revision from **Local workspace** to revisit its evidence and notes. Reimport a URL to check for a newer revision. Decisions stay on this machine.

The companion reads paginated patches from GitHub’s PR files API. Large or binary files can have partial or unavailable patches, and GitHub limits this endpoint to 3,000 files. Use the GitHub link for additional context.

The SQLite database lives at `~/.local/share/kingside-pr-review/reviews.sqlite`. Set `REVIEW_DATA_DIR` to change the directory and `PORT` to change the local server port.

## Evidence in the two examples

- **#386.** Four local probes called the base and head strict parser with the same FEN and called the head repair API. The board displays the input. Each result contains the returned error or canonical position and any recorded repair codes.
- **#393.** Two exports of the annotated Opera Game fixture matched the default and mainline-only goldens. The replay positions and variations were read from those goldens with python-chess. The PGN shown is the pinned golden text. The two outputs compare writer options at the same revision.

The checked-in sample data records the exact source revisions and includes the associated patch text. The companion displays recorded observations and never executes imported PR code.
