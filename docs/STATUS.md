# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-12-26 by Claude Code

## Goal

Deliver stage 1 of the approved Mac MVP, which lets the user browse but doesn't change their files. Use small PRs that are easy to review. Stage 1 covers AC-01–AC-03, AC-07 and the non-tab parts of AC-08 in [SPEC.md](SPEC.md).

## State

- `main` has the project setup, CI, the Claude review workflow, read-only browsing and saved settings in Rust, and the UI with two panes (PRs 1–9, merged).
- The repository is public under PolyForm Strict ([decision 0003](decisions/0003-publish-the-source-under-polyform-strict.md)).
- The `protect-main` ruleset has been active since 2026-11-29. It requires a PR and passing `web`, `rust` and `check` jobs, allows only squash merges, and blocks force pushes and deleting `main`.
- Claude review works. `@claude review` was tested on PR 5 on 2026-12-26 and replied in under a minute.
- The current PR (FLD-6) adds saved pairs, the settings panel (theme, language, hidden files), startup warnings and session saving to the UI. It also lets interface-only PRs skip the Mac CI job.
- The installed copy still has a bug that is fixed on `main`: quitting with ⌘Q doesn't save the window position. FLD-7 brings the next installed version.
- PR 6 (merged) lets documentation-only changes skip the `web` and `rust` CI jobs, and stopped running CI after merges. The owner decided both on 2026-12-26. The Rust cache already saved on `main` still speeds up PRs, until GitHub deletes it after seven days without use.
- On 2026-12-26 the owner turned on secret scanning and push protection, subscribed to the Foldr project in Vikunja, and confirmed that December's Actions usage was billed at $0.
- A complete stage 1 version is on the local branch `feat/stage-1-browsing`. **Never push it**, because its commits include a personal email. Use it only as a source for the smaller PRs. Its `docs/STATUS.md` and `docs/assumptions.md` list its open checks. Its decision 0003, about file access and signing, needs the next free number when it is brought over.
- `backup/main-before-noreply` is a local backup of `main` from before its commits were changed to the GitHub noreply email. **Never push it.**

## Planned PRs

Open one at a time. Group changes that make sense to review together. Size is only a guide.

1. Saved pairs, settings and session saving in the UI (FLD-6, in review)
2. Full Disk Access setup, local signing and the installer (FLD-7)

## Next step

After the owner merges the current PR, start FLD-7 unless the owner names another task.

## Blockers and open questions

Owner actions, not confirmed yet:

- **Vikunja:** decide whether to use email reminders, and test a reminder on a task the agent created.

Open questions:

- **CI:** a canceled Mac job made `check` fail, as it should (PR 5). A failing job hasn't been tested yet. Skipping for documentation-only changes was tested locally, but the first documentation-only PR will be its first test on GitHub.
- **Mac runners:** on 2026-12-26 several CI jobs waited minutes for a GitHub Mac, and three never got one. The owner decided the same day to stay on GitHub's Macs. If `rust` fails with "not acquired by Runner", rerun the failed jobs. The current PR makes interface-only PRs skip `rust`, as the owner approved. This was tested locally, but not on GitHub yet.
- **Before stage 2:** merge all stage 1 PRs, finish the stage 1 checks, and replace the file-changing lint rule with a similar limit for the approved file operation code.
- **Before stage 3:** should moving items between Foldr and Finder with the clipboard stay out of the MVP? This is a proposal. AC-13 covers copying only.

## Last verified

- Command: the parts of `pnpm verify`, run separately: `pnpm build`, `pnpm exec biome ci .`, `pnpm test` and `pnpm verify:rust`
- Revision: `b4fc90c`
- Working tree: clean
- Result: passed, with 41 UI tests and 35 Rust tests
- Real app, on `2ceb46b`, before saves were put in order: in a test copy showing only generated files, these worked: saving and reopening a pair, changing the theme, language and hidden files, restoring the folders, settings and window after a restart, and the warning and recovery after `settings.json` was damaged.
- Hosted CI: passed on PR 9 at `de5e6f1`. Results for the current PR are on GitHub.
- Not run: `pnpm app`, renaming, reordering and deleting pairs in the real app (covered by UI tests), opening a real file in its default app, browsing exFAT disks, and VoiceOver
