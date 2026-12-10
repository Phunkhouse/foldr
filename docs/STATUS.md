# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-12-10 by Claude Code

## Goal

Deliver stage 1 of the approved Mac MVP, which lets the user browse but doesn't change their files. Use small PRs that are easy to review. Stage 1 covers AC-01–AC-03, AC-07 and the non-tab parts of AC-08 in [SPEC.md](SPEC.md).

## State

- The GitHub repository `Phunkhouse/foldr` is public under the PolyForm Strict License 1.0.0. PR 1 is merged: project setup, CI, the rule that limits which pages the app can load, and a basic window. Its ready CI run took 3.5 minutes, 2 min 50 s of it in the Mac job, which compiled Tauri twice without a cache.
- PR 2 (`chore/faster-ci`) switches to Standard CI, runs `web` and `rust` at the same time, caches Rust builds and checks `main` after each merge. From now on, PRs are opened ready for review, not as drafts.
- A complete stage 1 version is on the local branch `feat/stage-1-browsing`. **Never push it**, because its commits include a personal email. Use it only as a source for the smaller PRs. The owner tried the version installed in Applications.
- On that branch, Full Disk Access setup works. Whether access stays on after an update is untested. Its `docs/STATUS.md` and `docs/assumptions.md` list the other open checks.
- `backup/main-before-noreply` is a local backup of `main` from before its commits were changed to the GitHub noreply email. **Never push it.**
- No Vikunja tasks were created or changed.

## Planned PRs

Open one at a time. Group changes that make sense to review together. Size is only a guide.

1. Project setup, CI and a basic window (merged)
2. Faster Standard CI
3. Claude PR review, using the starter pack
4. Read-only browsing in Rust
5. Saved settings, session and window position
6. Two panes, navigation and sorting
7. Saved pairs, settings and session restore in the UI
8. Full Disk Access setup, local signing and the installer

## Next step

Measure PR 2's CI with and without the cache, then ask the owner to review it. After it is merged, check that the run on `main` saves the cache, then start PR 3.

## Blockers and open questions

- **CI failures:** a failing or canceled job hasn't been tested yet.
- **PR 3:** before adding Claude PR review, check what it costs and which account or secret it needs. It must not cost any money.
- **Billing:** the owner checks that Foldr's December Actions usage shows $0. The `gh` CLI lacks the permission to read it.
- **Branch protection:** after PR 2, ask the owner about requiring `check` before merging. GitHub's plans page lists it for public repositories on Free. Until then, follow the merge rule.
- **Before stage 2:** merge all stage 1 PRs, finish the stage 1 checks, and replace the file-changing lint rule with a similar limit for the approved file operation code.
- **Before stage 3:** should moving items between Foldr and Finder with the clipboard stay out of the MVP? This is a proposal. AC-13 covers copying only.

## Last verified

The exact commit and results are in the latest PR description. Run `pnpm verify` again after any later change except one that only updates this file.
