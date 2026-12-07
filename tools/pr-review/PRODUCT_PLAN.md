# A pull request review workspace for Kingside

**Recommendation.** Prototype a small, separate GitHub companion with Kingside as the pilot. Compare it with two close substitutes before building the general review platform. The main screen should help a maintainer answer three questions: What behavior is changing? What evidence supports it? Which decisions should I revisit after a new push?

## Current build and next milestones

The local companion imports GitHub PRs, displays a unified diff, and stores decisions against a base/head pair. The two bundled chess reviews include recorded outputs and interactive boards. On ordinary JS and TS changes it can open an unambiguous changed test beside its implementation, based on the filename. Reviewers can move through unanswered items and prepare a Markdown draft of their decisions with revision-pinned links. [Run the companion](./README.md)

| Order | Deliverable | How we will know it works |
| --- | --- | --- |
| Next | Import a structured test result from a real Kingside CI run, including the producer, checkout SHA, test case, input and output. | A new PR can show a specific observed result without hand-authoring a sample. An artifact from a different revision is visibly historical. |
| Then | Explain re-review after a push. Compare the files, tests and artifacts cited by each decision. | Changing a fixture brings the corresponding decision back to the reviewer with a link to what changed. Old notes remain readable at their original revision. |
| Pilot | Have maintainers review matched live PRs in GitHub, PR Review Canvas and the companion. | Measure time to a correct explanation, missed evidence gaps and voluntary repeat use. Use the results to choose between extending Canvas and investing in the standalone tool. |

## Distribution plan for other repositories

Ship one local CLI with a prebuilt web interface. GitHub.com is the first supported host. A reviewer should be able to open a Go, Python, Rust or TypeScript PR from any directory. Node.js is a requirement on the reviewer's machine only. The target project can use any language or package manager.

### First-run experience

Proposed command after the first registry release: `npx kingside-pr-review https://github.com/OWNER/REPO/pull/42`. The package name is provisional. The command starts the loopback server, imports the URL through the reviewer's existing GitHub CLI login and prints a link to that specific revision. With no argument, it opens the local workspace. A later `--current` option can resolve the checked-out branch with `gh pr view`. A pasted URL should always work independently of the current directory. [npm exec](https://docs.npmjs.com/cli/v11/commands/npm-exec/)

| Layer | Shared across repositories | First implementation |
| --- | --- | --- |
| GitHub import and review | Read the PR, inspect patches, save a decision, export a Markdown review. | Reuse the current importer, SQLite store and UI. Key records by host, stable repository identity, PR and revision. Make the chess demos opt-in for new installations. |
| Evidence format | Any CI system can emit a small versioned JSON artifact. | Start with one fixture result containing repository and revision IDs, input, expected and observed output, runner, result and source/test locations. Validate its schema, file anchors and revision before displaying it. |
| Display | Every project gets a text or structured-value comparison. | Dispatch on a declared evidence type. Ship the Kingside chess renderer as the first optional adapter. Unknown types retain their inspectable data. |
| Forge support | The UI and review history can consume the same normalized PR and changed-file records. | Keep GitHub CLI access behind a provider interface when a second host is requested. Add GitLab only after the GitHub workflow passes its pilot. |

### Release sequence

1. **Package locally.** Add a Node shebang CLI entry under `bin`, a version, license and a `files` allowlist. Include the production server, built UI, a copy of this plan for the developer page, required data and license. Build before packing. Run the tarball in a clean directory with Node 24+, without the source checkout, a dev server or a separate frontend build. Verify help, startup, data-directory overrides, port conflicts and useful errors for missing GitHub credentials. [npm package manifest](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/)
2. **Prove portability.** Use the tarball on a Kingside PR and two unrelated repositories in different languages. Include a private-repo smoke test with an authorized account. Verify first import, a second revision, preserved notes and a usable GitHub draft. The first release should require zero changes in the reviewed repo.
3. **Add optional CI evidence.** Validate one ordinary text/JSON result from a second repository alongside one Kingside chess result. Accept the artifact from an existing CI run. Display missing, stale and incompatible evidence explicitly. Measure the time to first useful result with and without an adapter.
4. **Publish a pilot release.** Choose an available npm name under an owned scope or account, review the packed file list, tag the tested version and release under a prerelease dist-tag. Pin the version in pilot instructions. Configure trusted CI publishing for subsequent releases where supported. Promote to stable after the cross-repo smoke tests and reviewer pilot. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)

## What the research found

GitHub returned 39 pull requests created between November 28 and December 6, 2026. The median was 814 changed lines across 14 files, calculated as additions plus deletions. Twenty-six exceeded Kingside's 400-line guideline and 18 changed at least 1,000 lines. The seven open PRs had a median of 1,366 changed lines. These counts include tests, docs, lockfiles and generated material. They measure patch size, and we have no baseline for active review time. [Pull requests](https://github.com/ice-009/kingside/pulls?q=is%3Apr) · [Contribution guidelines](../../CONTRIBUTING.md)

All 35 non-bot PR descriptions in the census had a linked issue, implementation explanation, testing section, way to try the change, and an AI attribution marker. Those markers are self-reported. Across all 39 PRs, GitHub returned two formal review records, both approvals on Dependabot updates (#394 and #395). I inspected ten PR descriptions and patches in detail. That leaves first-pass self-review as the stronger immediate use case. The cost of re-review after a push remains a hypothesis for Kingside itself.

| Kingside PR | What a reviewer needs to distinguish |
| --- | --- |
| [#386 · FEN repair](https://github.com/ice-009/kingside/pull/386) | The same malformed input fails in strict mode and can succeed in opt-in lenient mode. Some malformed positions remain errors. |
| [#393 · PGN export](https://github.com/ice-009/kingside/pull/393) | Round-trip content, byte stability, external parser compatibility and the semantics of turning off annotations are separate claims with different evidence. |
| [#398 · Native capability adapters](https://github.com/ice-009/kingside/pull/398) | A contract test against fake native backends answers a different question from a run on a real desktop or phone. The linked issue calls for real shell behavior and the PR calls out future bridge integration. |
| [#397 · Storybook](https://github.com/ice-009/kingside/pull/397) | The lockfile accounts for 2,212 of 2,843 changed lines. The PR explains the test-runner substitution and defers deploy previews and high-contrast support. |
| [#385 · Flaky tests](https://github.com/ice-009/kingside/pull/385) | The PR reports 80 runs of the new shutdown test under load. The issue asks for 200 consecutive runs of each test. A generic green check provides a different signal. |

Research on modern code review identifies understanding the change as a major part of reviewers' work. A newer single-enterprise study found that a push for higher AI-assisted PR throughput roughly doubled per-reviewer load. Kingside’s own pilot should measure the effect on active review time. GitHub also ships native stacked PRs, which provides an existing remedy when a change can be split into separately reviewable steps. The workbench should be useful on each step in a stack as well as on a single PR. [Microsoft research, 2013](https://www.microsoft.com/en-us/research/publication/expectations-outcomes-and-challenges-of-modern-code-review/) · [Microsoft research, 2026](https://www.microsoft.com/en-us/research/publication/ai-writes-faster-than-humans-can-review-a-longitudinal-study-of-an-enterprise-2x-mandate/) · [GitHub stacked PRs](https://docs.github.com/en/pull-requests/get-started/about-stacked-prs)

## Competitive landscape

These are documented capabilities as of December 6, 2026. The comparison uses public docs and examples, without private product trials.

| Product | What already overlaps |
| --- | --- |
| GitHub and Copilot | A PR description alongside the diff, per-file viewed state, and findings tracked across review rounds. [Files Changed](https://blog.github.com/changelog/2026-01-22-improved-pull-request-files-changed-page-on-by-default/) · [Copilot review updates](https://blog.github.com/changelog/2026-09-18-copilot-code-review-an-improved-review-experience/) |
| CodeRabbit | Ordered review layers, semantic diff, surrounding definitions, a PR overview and a sequence diagram where applicable. [Overview](https://www.coderabbit.ai/blog/introducing-overview) · [Review interface](https://www.coderabbit.ai/blog/coderabbit-review-reads-a-pr-how-author-would-explain-it) |
| Greptile | A guided code tour with full diff, inline context and chat. TREX runs targeted tests and attaches runtime evidence to findings. [PR inbox](https://www.greptile.com/blog/code-review-is-evolving) · [TREX](https://www.greptile.com/trex) |
| Qodo | Flags gaps against linked requirements or specs and cites relevant context alongside findings. [Review anatomy](https://docs.qodo.ai/code-review/comment-anatomy) · [Spec Agent](https://docs.qodo.ai/code-review/view-requirement-gaps-in-findings) |
| Graphite, Reviewable and Pyor | PR revision comparisons, file-level review state, improved diff navigation, and in Pyor's case review-oriented AI grouping. [Graphite versions](https://www.graphite.com/docs/pull-request-versions) · [Reviewable files](https://docs.reviewable.io/files.html) · [Pyor guide](https://pyor.review/docs) |
| Review Assist, Agent Review and Entire | Reviewed intent and agent provenance alongside code. Review Assist validates diff coverage and presents a guided review. Agent Review tracks evidence units and submits human GitHub reviews. Entire keeps intent, session traces and outcomes together in its forge. [Review Assist](https://github.com/uditk2/review-assist) · [Agent Review](https://github.com/markrussinovich/agent-review) · [Entire](https://entire.com/news/entire-launches-an-independent-git-forge-for-agent-human-collaboration) |
| Chromatic and Diffraction | Visual baselines, before-and-after changes and review around UI behavior. Diffraction supplies recorded browser steps and replays. [Chromatic](https://www.chromatic.com/docs/in-pull-request/) · [Diffraction](https://www.diffraction.sh/) |
| Proof | A close substitute for requirement-level evidence. The public Omarchy example shows before-and-after parser output, linked tests, pending human approval and a recheck after the baseline changes. Its workflow uses explicit requirements and change records. [Omarchy example](https://reqproof.com/) · [Change records](https://reqproof.com/changes) |
| PR Review Canvas | A close substitute for the local reviewer interface. It already provides layered diffs, linked tests, attention points, review sign-off, incremental regeneration and carry-over for identical patches. [Interactive example](https://vintasoftware.github.io/pr-review-canvas/) · [Reference](https://github.com/vintasoftware/pr-review-canvas/blob/main/docs/reference.md) |
| visualdiff.ai and proof-pr | visualdiff.ai offers a prioritized reading plan, an intent-to-diff comparison and change control. proof-pr packages revision-linked logs and reviewer decisions into a structured receipt with a CI consumer. [visualdiff.ai docs](https://visualdiff.ai/docs) · [proof-pr](https://github.com/saagpatel/proof-pr) |
| aictrl and ai-pr-review | Explorable diagrams with code and diffs, or a narrated tour with comprehensive file coverage and GitHub review submission. [aictrl](https://aictrl.dev/features/explain-pr) · [ai-pr-review](https://github.com/houshuang/ai-pr-review) |

I also created a local two-layer PR Review Canvas for the actual #386 base and head and loaded it in Chrome. It grouped the parser, tests and exports, folded the learning note, and surfaced a test coverage panel. This is a credible baseline for directly improving Kingside reviews. The separate evidence view would show the three observed outcomes for the same input and keep the prior output identifiable after a simulated push.

**Differentiation to test.** Start with a GitHub URL and the tests that already exist, then let a reviewer inspect a behavior in the language of the product. For Kingside, the default view of a FEN fixture can be a board with the changed castling rights highlighted. The default view of a PGN fixture can be a replayable move tree with the removed variation or annotation highlighted. The implementation diff, fixture, actual result and decision should all be one click away. A small repository-owned adapter translates a structured artifact into this view. The same approach could later show an API payload, CLI session or cross-runtime parity result with the same evidence and navigation model.

Proof already covers much of the requirement-to-evidence loop, and PR Review Canvas already covers much of the review interface. The testable product advantage is a faster route from an existing PR to an inspectable, domain-specific behavior comparison, with per-question reasons to revisit evidence after a push. Treat that as a workflow hypothesis. A research prototype also describes dependency-triggered revalidation of review evidence, evaluated on synthetic histories. [REVAL position paper](https://arxiv.org/abs/2611.23275)

## The review experience

1. **Paste a GitHub PR link.** Open the available full diff immediately. Show the linked issue, the head revision, and three to five specific review questions when a review plan is available. A dependency bump can open straight to its manifest and lockfile diff.
2. **Choose a behavior.** For FEN repair, show “What happens when a pasted position only contains the board?” The main pane opens the relevant code and test together. The evidence pane shows the input and the actual outputs. The reviewer can switch to full file context and the complete PR diff in one action.
3. **Record a decision.** Keep choices simple: inspected, needs evidence, or needs changes. Show the source of each claim, whether the evidence was observed at the selected revision, and the checks associated with it. A reviewer can draft a question and finish the review on GitHub.
4. **Return after a push.** Bring forward the previous decisions and show the reason each one needs another look. For example, “The malformed-input fixture changed” links directly to the old and new source. Keep historical decisions visible with their original revision.

Use a restrained three-column desktop layout, with review questions on the left, source and diff in the middle, and evidence on the right. Keep the revision visible while scrolling. At smaller widths, put evidence immediately before the related diff. Use text and icons for status, keyboard navigation for the question list, and source links that survive reloads. Collapse large lockfiles and generated files behind labeled rows with their line counts. Every changed file remains reachable in the full diff.

### What the workspace could show today

I ran a standalone Node probe against the base and head of #386 using four existing test scenarios. This was a local sample. [Implementation at head](https://github.com/ice-009/kingside/blob/38cb5b78353a3b45cdc350c9346f15dda6432737/packages/chess-core/src/fen.ts#L350) · [Test cases](https://github.com/ice-009/kingside/blob/38cb5b78353a3b45cdc350c9346f15dda6432737/packages/chess-core/src/fen-lenient.test.ts#L10)

| Input | Base strict | Head strict | Head repair |
| --- | --- | --- | --- |
| Placement only | `wrong_field_count` | `wrong_field_count` | Fills defaults and reports one repair |
| Stale castling rights | `invalid_castling` | `invalid_castling` | Keeps `Kq` from `KQkq` and reports two repairs |
| Valid starting position | Accepted | Accepted | Accepted with zero repairs |
| Missing black king | `missing_king` | `missing_king` | `missing_king` |

For #393, I ran the annotated PGN fixture through the writer. Default and mainline-only outputs matched their checked-in goldens. Default output reparsed with equivalent game content and serialized again to identical bytes. This run used Kingside's own comparator and two goldens for one input. I repeated the content and byte-stability checks on the PR’s 300 seeded representable trees. I separately ran python-chess 1.11.2 against the seven goldens (12 games) and the 300 generated exports. Both batches returned zero parse errors. Lichess import remains a separate question from issue #100 and was outside these runs. [Writer](https://github.com/ice-009/kingside/blob/65fa94f468791a46a455cdd204bbab3073a13959/packages/chess-core/src/pgn/writer.ts#L104) · [Issue #100](https://github.com/ice-009/kingside/issues/100)

## MVP and implementation

Build the evaluation slice locally in TypeScript with React and Vite. Use SQLite when it needs to persist real review history. Assess extending PR Review Canvas before implementing a full diff and sign-off UI. Its existing guided diffs are the comparison baseline, and its Apache-licensed repository is an implementation option if a small extension can host typed evidence and revision-specific decisions. In source revision `62bf77f`, test entries already carry a behavior description, status and code anchor. The incremental review compares code patches and computes the carry-over on the reviewer’s machine. A spike could add a separate structured evidence panel to those entries. [Test entry schema](https://github.com/vintasoftware/pr-review-canvas/blob/62bf77f993e80513934f88321bf89ddcfc60c9ba/src/contract/review-artifact.ts#L208) · [Carry-over decision](https://github.com/vintasoftware/pr-review-canvas/blob/62bf77f993e80513934f88321bf89ddcfc60c9ba/docs/adr/0002-incremental-canvas-carry-rules.md) Use the authenticated GitHub CLI for read access and GitHub metadata. Retrieve Git objects into a separate cache and build the diff against the merge base using immutable revision IDs. Start with three safe rendering primitives owned by the companion: text output, a structured value comparison and a chess position/replay. The Kingside adapter emits a validated JSON payload for one of these formats. The rendered output is linked to the matching Git objects and test fixture. GitHub PR content supplies data and references inside that schema.

```mermaid
flowchart LR
    A[GitHub pull request] --> B[Revision and full diff]
    B --> C[Review questions and code anchors]
    D[Selected test outputs and CI links] --> E[Evidence validation]
    C --> F[Review workspace]
    E --> F
    F --> G[Local decisions]
    G --> H[Human review on GitHub]
    B --> I[Compare revisions]
    G --> I
    I --> F
```

| Record | Minimum data |
| --- | --- |
| Revision | Repository ID, PR number, base SHA, merge-base SHA, head SHA, time observed |
| Review question | Stable ID, wording, cited issue or author source, linked hunks, explicit scope and relevant dependency paths |
| Evidence | Type, producer, input or fixture digest, observed revision and environment, expected and observed results, source link, payload digest |
| Decision | Reviewer, question, outcome, reason, timestamp and the precise question, source and evidence versions reviewed |

**Evidence rules.** A checked-in test means “test exists.” A PR description means “author reports.” A CI result means “job passed at this checkout.” A parsed result for a named test or fixture may support that scenario at the recorded revision. Record whether CI checked out the PR head or the synthetic merge commit. Show missing, expired and mismatched evidence with their actual status. A green job and a model-generated explanation never upgrade a scenario to executed. [GitHub Actions PR event semantics](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)

**Revisions.** Store an immutable snapshot for every observed revision. For the first implementation compare whole relevant file blobs, the wording and source of the question, the base and merge-base revisions, and the linked fixture or evidence payload. Reopen a decision when a tracked input changes. When all declared inputs still match, offer the old decision as context and display the revision at which it was made. Evidence from the previous head remains historical until a new artifact is verified. Accidental drops, renamed files, missing old revisions and changes outside an incomplete dependency set should produce a clear review prompt. Test re-review with controlled revisions initially since the inspected Kingside history lacks enough formal review rounds.

**Integrations.** The first version can export a draft with commit-pinned links and open GitHub's own review UI. Add posting only after the pilot. Before posting, show the precise review and verify the head again. Use the review endpoint with the reviewed commit explicitly set, and handle GitHub's stale or invalid anchors by preserving the local draft. Handle self-review eligibility through GitHub. The PR file API caps responses at 3,000 files, so prefer Git for completeness and visibly enumerate any binary, oversized or unavailable content. [GitHub reviews API](https://docs.github.com/en/rest/pulls/reviews) · [Pull request files API](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests-files)

**Model use.** Start with human-curated questions for the pilot. Later, use a model to propose questions and link known IDs from the diff, issue and evidence manifest. Validate every anchor, let users edit the proposed scope, and show unassigned changes. Render author text and model output as untrusted data, and keep test execution outside the assistant and the browser. Use recorded artifacts from trusted sources first. If running external PR code becomes necessary, use disposable isolated CI with minimum permissions and no repository secrets.

## Build and validation sequence

Allow roughly two engineering weeks for a single-developer pilot. Treat this as a planning estimate.

| Stage | Deliverable and exit condition |
| --- | --- |
| Days 1–2 | Build the FEN and PGN evidence views for #386 and #393. Compare the flows with the PR Review Canvas sample and the public Proof Omarchy example. Measure whether showing the board or variation makes the intended behavior quicker to explain than source and prose alone. |
| Days 3–5 | Import PRs, render the full split or unified diff, expose code and test links from each question, record a local decision. Verify line mapping, pagination, binary entries and large lockfiles with Kingside examples. |
| Days 6–8 | Ingest a structured test artifact and persist revisions. Simulate an unrelated edit, a fixture edit, a base advance and an unavailable prior revision. Confirm the UI gives a precise reason for the review state in each case. |
| Days 9–10 | Compare the workspace with GitHub and PR Review Canvas on #386, #393, #397 and #398 plus two live PRs if available. Evaluate Proof separately for artifact setup effort and its recheck workflow. Include a small maintenance PR to make sure the workflow stays lightweight. |

Use the same rubric in each tool:

| Task | Correct answer the facilitator checks |
| --- | --- |
| #386 · Explain the user-visible change | A board-only input still fails under the default parser. Opt-in repair fills defaults. Missing kings still fail. Locate the condition and one matching input. |
| #393 · Check the export change | The annotated fixture retains its variations by default. Mainline-only removes them. Identify one result from the external parser and one external compatibility requirement still lacking an observed result. |
| #397 · Identify deferred behavior | Explain why Vitest browser tests replace the older runner. Identify the missing deploy preview and high-contrast theme from the stated PR scope. |
| #398 · State what was tested | Point to the shared adapter contract and identify where native bridge fakes were used. Explain what real-device behavior still needs evidence. |
| Simulated second round | Identify the affected castling question after its fixture changes and locate the historical result. Explain what can be carried as context when another question’s declared inputs still match. |

Measure active time to explain the change correctly, time to locate supporting code and evidence, comprehension accuracy, number of unsupported claims called out, and time on the second pass. Use matched questions, alternate tool order across examples, and record setup time separately. If Kingside has only one reviewer, treat pilot measurements as directional and recruit a few maintainers before making broader claims.

If the behavior view adds value and existing tooling can host it, build an integration. If reviewers miss the linked evidence or revision workflow in the baseline, build the separate workspace. If both options yield comparable results to the baseline, adopt the existing tool for Kingside and keep the fixture examples. A reasonable build gate is at least 25% lower median time to a correct explanation, comparable or better comprehension, full visibility of changed files, and zero stale decisions presented as current in the revision tests. Track voluntary repeat use on live PRs. Defer hosted collaboration, general-purpose chat, broad language graphs and automated test generation until the comparison shows reviewers value the behavior-and-evidence workflow.
