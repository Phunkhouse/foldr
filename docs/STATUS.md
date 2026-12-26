# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-12-10 by Claude Code

## Goal

Deliver stage 1 of the approved Mac MVP, which lets the user browse but doesn't change their files. Use small PRs that are easy to review. Stage 1 covers AC-01–AC-03, AC-07 and the non-tab parts of AC-08 in [SPEC.md](SPEC.md).

## State

- The GitHub repository `Phunkhouse/foldr` is public under the PolyForm Strict License 1.0.0. PR 1 is merged: project setup, CI, the rule that limits which pages the app can load, and a basic window. Its ready CI run took 3.5 minutes, 2 min 50 s of it in the Mac job, which compiled Tauri twice without a cache.
- PR 2 (merged) switched to Standard CI, to running `web` and `rust` at the same time, cached Rust builds and checks `main` after each merge. A cached run takes about 1 minute. From now on, PRs are opened ready for review, not as drafts.
- A complete stage 1 version is on the local branch `feat/stage-1-browsing`. **Never push it**, because its commits include a personal email. Use it only as a source for the smaller PRs. The owner tried the version installed in Applications.
- On that branch, Full Disk Access setup works. Whether access stays on after an update is untested. Its `docs/STATUS.md` and `docs/assumptions.md` list the other open checks.
- `backup/main-before-noreply` is a local backup of `main` from before its commits were changed to the GitHub noreply email. **Never push it.**
- On 2026-12-10 the owner asked for the planned work in Vikunja. FLD-3 to FLD-18 are in Backlog, each with one type label and no priority.
- PR 3 (merged) moved new agent tasks to Backlog. FLD-2, Claude PR review, is In Progress on `chore/claude-review`.

## Planned PRs

Open one at a time. Group changes that make sense to review together. Size is only a guide.

1. Project setup, CI and a basic window (merged)
2. Faster Standard CI (merged)
3. Vikunja rules: new tasks go to Backlog (merged)
4. Claude PR review, using the starter pack (FLD-2)
5. Read-only browsing in Rust (FLD-3)
6. Saved settings, session and window position (FLD-4)
7. Two panes, navigation and sorting (FLD-5)
8. Saved pairs, settings and session restore in the UI (FLD-6)
9. Full Disk Access setup, local signing and the installer (FLD-7)

## Next step

The owner installs the Claude GitHub App for Foldr, adds the `CLAUDE_CODE_OAUTH_TOKEN` secret and reviews the FLD-2 PR. After it is merged, test `@claude review` on the next PR, then start the next task the owner names.

## Blockers and open questions

- **CI failures:** a failing or canceled job hasn't been tested yet.
- **FLD-2:** Claude review costs no money: the public repository's runners are free, and it uses the owner's Claude plan, counting toward its usage limits. It can't be tested until it is on `main`.
- **Billing:** the owner checks that Foldr's December Actions usage shows $0. The `gh` CLI lacks the permission to read it.
- **Branch protection:** after PR 2, ask the owner about requiring `check` before merging. GitHub's plans page lists it for public repositories on Free. Until then, follow the merge rule.
- **Before stage 2:** merge all stage 1 PRs, finish the stage 1 checks, and replace the file-changing lint rule with a similar limit for the approved file operation code.
- **Before stage 3:** should moving items between Foldr and Finder with the clipboard stay out of the MVP? This is a proposal. AC-13 covers copying only.

## Last verified

The exact commit and results are in the latest PR description. Run `pnpm verify` again after any later change except one that only updates this file.
