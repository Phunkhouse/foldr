# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-11-29 by Claude Code

## Goal

Deliver stage 1 of the approved Mac MVP, which lets the user browse but doesn't change their files. Use small PRs that are easy to review. Stage 1 covers AC-01–AC-03, AC-07 and the non-tab parts of AC-08 in [SPEC.md](SPEC.md).

## State

- The private GitHub repository is `Phunkhouse/foldr`. PR 1 (`feat/app-setup`) adds the project setup, Budget-conscious CI, the rule that limits which pages the app can load, and a basic window.
- A complete stage 1 version is on the local branch `feat/stage-1-browsing`. **Never push it**, because its commits include a personal email. Use it only as a source for the smaller PRs. The owner tried the version installed in Applications.
- On that branch, Full Disk Access setup works. Whether access stays on after an update is untested. Its `docs/STATUS.md` and `docs/assumptions.md` list the other open checks.
- `backup/main-before-noreply` is a local backup of `main` from before its commits were changed to the GitHub noreply email. **Never push it.**
- No Vikunja tasks were created or changed.

## Planned PRs

Open one at a time. Group changes that make sense to review together. Size is only a guide.

1. Project setup, Budget-conscious CI and a basic window
2. Claude PR review, using the starter pack
3. Read-only browsing in Rust
4. Saved settings, session and window position
5. Two panes, navigation and sorting
6. Saved pairs, settings and session restore in the UI
7. Full Disk Access setup, local signing and the installer

## Next step

The owner reviews draft PR 1. Ask the owner to check GitHub's remaining included usage before marking it ready. After CI passes, the owner approves it and it is merged, start PR 2.

## Blockers and open questions

- **First CI run:** measure the Mac job. Check that the draft skips all three jobs, and that the ready PR runs them. Failures and delayed draft events haven't been tested.
- **PR 2:** before adding Claude PR review, check what it costs and which account or secret it needs. It must not cost any money.
- **Branch protection:** GitHub's plans page lists it for private repositories on Pro, but not on Free. The owner's plan hasn't been checked. Follow the merge rule even if GitHub doesn't enforce it.
- **Before stage 2:** merge all stage 1 PRs, finish the stage 1 checks, and replace the file-changing lint rule with a similar limit for the approved file operation code.
- **Before stage 3:** should moving items between Foldr and Finder with the clipboard stay out of the MVP? This is a proposal. AC-13 covers copying only.

## Last verified

The exact commit and results are in the PR 1 description. Run `pnpm verify` again after any later change except one that only updates this file.
