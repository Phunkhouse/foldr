# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-12-26 by Claude Code

## Goal

Deliver stage 1 of the approved Mac MVP, which lets the user browse but doesn't change their files. Use small PRs that are easy to review. Stage 1 covers AC-01–AC-03, AC-07 and the non-tab parts of AC-08 in [SPEC.md](SPEC.md).

## State

- `main` has everything planned for stage 1 (PRs 1–12, merged). Some checks are left.
- The repository is public under PolyForm Strict ([decision 0003](decisions/0003-publish-the-source-under-polyform-strict.md)).
- The `protect-main` ruleset has been active since 2026-11-29. It requires a PR and passing `web`, `rust` and `check` jobs, allows only squash merges, and blocks force pushes and deleting `main`.
- Claude review works. `@claude review` was tested on PR 5 on 2026-12-26 and replied in under a minute.
- The current PR updates panes when a disk disconnects or connects again.
- `4971450` was installed in Applications on 2026-12-26. Its signing identity is the same as before, and Full Disk Access stayed on after the update (C-13). The earlier version is in `.local/previous`.
- PR 6 (merged) lets documentation-only changes skip the `web` and `rust` CI jobs, and stopped running CI after merges. The owner decided both on 2026-12-26. The Rust cache already saved on `main` still speeds up PRs, until GitHub deletes it after seven days without use.
- On 2026-12-26 the owner turned on secret scanning and push protection, subscribed to the Foldr project in Vikunja, and confirmed that December's Actions usage was billed at $0.
- The local branch `feat/stage-1-browsing` was the source for the smaller PRs. **Never push it**, because its commits include a personal email.
- `backup/main-before-noreply` is a local backup of `main` from before its commits were changed to the GitHub noreply email. **Never push it.**

## Next step

Check VoiceOver and Reduce Motion in the installed app with the owner. The fix for disconnected disks isn't in the installed copy until the next install.

**Disks, 2026-12-26:** exFAT browsing, Czech names, a folder of 1,500 files, live updates and the "isn't connected" message worked. A pane showing a folder inside a disk kept its old list after the disk disappeared, because macOS reports that only for the disk's top folder. The current PR fixes it: Foldr also watches the list of disks, so panes update when a disk disconnects or connects again. Tested with an exFAT disk image, ejected and forced off. A real USB drive wasn't tested.

On 2026-12-26 the owner confirmed that these work in the installed app: opening a file in its default app, changing pairs, quitting with ⌘Q and reopening, and scrolling a large folder. Speed wasn't measured.

## Blockers and open questions

Owner actions, not confirmed yet:

- **Vikunja:** decide whether to use email reminders, and test a reminder on a task the agent created.

Open questions:

- **CI:** a canceled Mac job made `check` fail, as it should (PR 5). A failing job hasn't been tested yet. Skipping for documentation-only changes worked on GitHub (PR 12).
- **Mac runners:** on 2026-12-26 several CI jobs waited minutes for a GitHub Mac, and three never got one. The owner decided the same day to stay on GitHub's Macs. If `rust` fails with "not acquired by Runner", rerun the failed jobs. Interface-only PRs skip `rust` since PR 10. The first one will be the first test of this on GitHub.
- **Before stage 2:** finish the stage 1 checks above, and replace the file-changing lint rule with a similar limit for the approved file operation code.
- **Before stage 3:** should moving items between Foldr and Finder with the clipboard stay out of the MVP? This is a proposal. AC-13 covers copying only.

## Last verified

- Command: the parts of `pnpm verify`, run separately: `pnpm build`, `pnpm exec biome ci .`, `pnpm test` and `pnpm verify:rust`
- Revision: `dbec426`
- Working tree: clean
- Result: passed, with 50 UI tests and 40 Rust tests
- Real app, on `bf6fb1e` (the app code is the same): the release build, with a temporary home folder whose Trash was blocked. The access screen appeared before any folder, **Check again** and **Not now** worked, and Settings showed that access is off.
- Real app, on `dbec426`: the release build with a disk image. Both panes let go of the disk and opened it again by themselves. This was seen in the folders Foldr had open, not on screen, because the window was on another Space.
- Installer: used for the real install above. Other cases were tested in a temporary folder, with the real certificate. A first install and an update worked. When it failed or was stopped halfway, the earlier version came back. If backing up failed, the older backup and the installed app were kept. It refused to install while Foldr was open, and to replace a different app or a link.
- Hosted CI: passed on PR 11 at `9088fe7`. Results for the current PR are on GitHub.
- Not run: `pnpm app`, **Open System Settings** and **Show Foldr in Finder** in this version, and the stage 1 checks listed above
