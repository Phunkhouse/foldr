# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-12-26 by Claude Code

## Goal

Deliver stage 1 of the approved Mac MVP, which lets the user browse but doesn't change their files. Use small PRs that are easy to review. Stage 1 covers AC-01–AC-03, AC-07 and the non-tab parts of AC-08 in [SPEC.md](SPEC.md).

## State

- `main` has the project setup, a basic window, Standard CI and the Claude review workflow (PRs 1–6, merged). It has no file browsing yet.
- The repository is public under PolyForm Strict ([decision 0003](decisions/0003-publish-the-source-under-polyform-strict.md)).
- The `protect-main` ruleset has been active since 2026-11-29. It requires a PR and passing `web`, `rust` and `check` jobs, allows only squash merges, and blocks force pushes and deleting `main`.
- Claude review works. `@claude review` was tested on PR 5 on 2026-12-26 and replied in under a minute. FLD-2 is waiting for the owner to mark it Done.
- The current PR (FLD-3) adds read-only browsing in Rust: listing, temporary item IDs, disks, typed paths, opening items and folder watching. It has no UI yet, so the app looks the same. Saved settings come with FLD-4, and Full Disk Access with FLD-7.
- PR 6 (merged) lets documentation-only changes skip the `web` and `rust` CI jobs, and stopped running CI after merges. The owner decided both on 2026-12-26. The Rust cache already saved on `main` still speeds up PRs, until GitHub deletes it after seven days without use.
- On 2026-12-26 the owner turned on secret scanning and push protection, subscribed to the Foldr project in Vikunja, and confirmed that December's Actions usage was billed at $0.
- A complete stage 1 version is on the local branch `feat/stage-1-browsing`. **Never push it**, because its commits include a personal email. Use it only as a source for the smaller PRs. Its `docs/STATUS.md` and `docs/assumptions.md` list its open checks. Its decision 0003, about file access and signing, needs the next free number when it is brought over.
- `backup/main-before-noreply` is a local backup of `main` from before its commits were changed to the GitHub noreply email. **Never push it.**

## Planned PRs

Open one at a time. Group changes that make sense to review together. Size is only a guide.

1. Read-only browsing in Rust (FLD-3, in review)
2. Saved settings, session and window position (FLD-4)
3. Two panes, navigation and sorting (FLD-5)
4. Saved pairs, settings and session restore in the UI (FLD-6)
5. Full Disk Access setup, local signing and the installer (FLD-7)

## Next step

After the owner merges the current PR, start FLD-4 unless the owner names another task.

## Blockers and open questions

Owner actions, not confirmed yet:

- **Vikunja:** decide whether to use email reminders, and test a reminder on a task the agent created.
- **FLD-9:** the ruleset already requires `check`, so decide whether to mark the task Done.

Open questions:

- **CI:** a canceled Mac job made `check` fail, as it should (PR 5). A failing job hasn't been tested yet. Skipping for documentation-only changes was tested locally, but the first documentation-only PR will be its first test on GitHub.
- **Before stage 2:** merge all stage 1 PRs, finish the stage 1 checks, and replace the file-changing lint rule with a similar limit for the approved file operation code.
- **Before stage 3:** should moving items between Foldr and Finder with the clipboard stay out of the MVP? This is a proposal. AC-13 covers copying only.

## Last verified

- Command: the parts of `pnpm verify`, run separately: `pnpm build`, `pnpm exec biome ci .`, `pnpm test` and `pnpm verify:rust`
- Revision: `407d4b8`
- Working tree: clean
- Result: passed, with 2 UI tests and 18 Rust tests
- Speed: listing 20,500 generated items took about 75 ms in an unoptimized build on the owner's Mac.
- Hosted CI: passed on PR 6 at `6d744f3`. Results for the current PR are on GitHub.
- Not run: `pnpm app`, dragging the window, opening a real file in its default app, and browsing exFAT disks
