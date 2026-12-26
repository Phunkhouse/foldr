# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-12-26 by Claude Code

## Goal

Deliver stage 2 of the approved Mac MVP: safe copy, move, rename, new folder and Trash (R6–R8, D-10, AC-04–AC-06 in [SPEC.md](SPEC.md)). Use small PRs that are easy to review.

## State

- `main` has everything planned for stage 1 (PRs 1–13, merged), and the limit on file changes (PR 14): only `store.rs`, the `file_ops` module and test code may change files. On 2026-12-26 the owner postponed the checks that are left to before the first release (FLD-19): Full Disk Access after another update, a real USB drive, Reduce Motion and VoiceOver.
- The repository is public under PolyForm Strict ([decision 0003](decisions/0003-publish-the-source-under-polyform-strict.md)).
- The `protect-main` ruleset has been active since 2026-11-29. It requires a PR and passing `web`, `rust` and `check` jobs, allows only squash merges, and blocks force pushes and deleting `main`.
- Claude review works. `@claude review` was tested on PR 5 on 2026-12-26 and replied in under a minute.
- PR 15 (merged) is the first of five PRs for FLD-11: new folder and rename. Return renames the selected item in its row, and ⇧⌘N or the button above the list creates a folder. macOS checks the name and renames in one step, so nothing is replaced. If a disk can't do that, such as exFAT, Foldr explains it and changes nothing.
- `ace75a2`, with new folder and rename, was installed in Applications on 2026-12-26, with the same signing identity. Full Disk Access stayed on after an earlier update (C-13), and hasn't been checked after this one. The earlier version is in `.local/previous`.
- The current PR (`feat/trash`) is part 2 of FLD-11: Trash. ⌘⌫, or the button that appears at the bottom of a pane when something is selected, moves the selected items to the Trash of their own disk. Foldr checks each item right before moving it, and checks the folder again afterwards, so it reports what is really on the disk. If the Trash fails, it never deletes the item. Items that stay are left selected, with the reason. There is no confirmation, because items can be recovered, and nothing is selected afterwards.
- PRs 16 and 17 (merged) added a workflow that starts the `rust` job again when GitHub had no free Mac, and a button that also restarts a job that is still waiting.
- PR 6 (merged) lets documentation-only changes skip the `web` and `rust` CI jobs, and stopped running CI after merges. The owner decided both on 2026-12-26. The Rust cache already saved on `main` still speeds up PRs, until GitHub deletes it after seven days without use.
- On 2026-12-26 the owner turned on secret scanning and push protection, subscribed to the Foldr project in Vikunja, and confirmed that December's Actions usage was billed at $0.
- The local branch `feat/stage-1-browsing` was the source for the smaller PRs. **Never push it**, because its commits include a personal email.
- `backup/main-before-noreply` is a local backup of `main` from before its commits were changed to the GitHub noreply email. **Never push it.**

## Next step

After the owner merges the current PR and agrees to install it, ask them to recover a test file from the Trash in Finder (O-03). Then start part 3 of FLD-11, the copy engine. The owner agreed to this split of FLD-11 on 2026-12-26, one PR each: 1) new folder and rename, 2) Trash, 3) the copy engine in Rust with safety tests, 4) copying in the app with progress, cancel and name conflicts (Skip, Keep both, Cancel), 5) move.

**Disks, 2026-12-26:** exFAT browsing, Czech names, a folder of 1,500 files, live updates and the "isn't connected" message worked. A pane showing a folder inside a disk kept its old list after the disk disappeared, because macOS reports that only for the disk's top folder. PR 13 fixed it: Foldr also watches the list of disks, so panes update when a disk disconnects or connects again. Tested with an exFAT disk image, ejected and forced off. A real USB drive wasn't tested.

On 2026-12-26 the owner confirmed that these work in the installed app: opening a file in its default app, changing pairs, quitting with ⌘Q and reopening, and scrolling a large folder. Speed wasn't measured.

## Blockers and open questions

Owner actions, not confirmed yet:

- **Vikunja:** decide whether to use email reminders, and test a reminder on a task the agent created.

Open questions:

- **CI:** a canceled Mac job made `check` fail, as it should (PR 5). A failing job hasn't been tested yet. Skipping for documentation-only changes worked on GitHub (PR 12).
- **Mac runners:** on 2026-12-26 several CI jobs waited minutes for a GitHub Mac, and several never got one. The owner decided the same day to stay on GitHub's Macs and to retry automatically. All 15 jobs that got a Mac by 18:30 UTC did so within seconds, or after about 5 or 10 minutes, so a new start can find a free Mac sooner than waiting. **Not confirmed:** whether GitHub allows several automatic retries in a row. If not, use the button. Interface-only PRs skip `rust` since PR 10. The first one will be the first test of this on GitHub.
- **Before stage 3:** should moving items between Foldr and Finder with the clipboard stay out of the MVP? This is a proposal. AC-13 covers copying only.

## Last verified

- Command: the parts of `pnpm verify`, run separately: `pnpm build`, `pnpm exec biome ci .`, `pnpm test` and `pnpm verify:rust`
- Revision: `31d65a8`
- Working tree: clean
- Result: passed, with 63 UI tests and 58 Rust tests. The Trash tests use only temporary APFS and exFAT disk images: two items with the same name, folders, links, a different item with the same name, a folder that can't be changed, a locked item, a read-only disk and a blocked Trash folder.
- Trash in the real app, before the last small changes (`47bbcda`): a separate test copy with a temporary disk image. The shortcut moved one file. The button moved five of six items, and the locked file stayed. Contents were unchanged. The later arrow key and wording changes were checked only by UI tests.
- **Trash not tested:** recovery in Finder, the startup disk's own Trash, and a disk that has no Trash at all.
- Rename and new folder: seen in a browser with made-up files, in both languages and themes. **The owner hasn't confirmed them in the real app yet.**
- Retry workflow: the merged button for failed jobs ran on GitHub, and the new script restarted a waiting job on PR 17, which got a Mac within seconds. The new button itself and several automatic retries in a row are not tested yet.
- File limit: Clippy rejected all 112 listed functions in a temporary file, and an exemption in ordinary code failed the test.
- Real app, on `bf6fb1e` (the app code is the same): the release build, with a temporary home folder whose Trash was blocked. The access screen appeared before any folder, **Check again** and **Not now** worked, and Settings showed that access is off.
- Real app, on `dbec426`: the release build with a disk image. Both panes let go of the disk and opened it again by themselves. This was seen in the folders Foldr had open, not on screen, because the window was on another Space.
- Installer: used for the real install above. Other cases were tested in a temporary folder, with the real certificate. A first install and an update worked. When it failed or was stopped halfway, the earlier version came back. If backing up failed, the older backup and the installed app were kept. It refused to install while Foldr was open, and to replace a different app or a link.
- Hosted CI: passed on PR 17 at `cc3c816`. The current PR is checked on GitHub.
- Not run: `pnpm app`, **Open System Settings** and **Show Foldr in Finder** in this version, and the postponed checks (FLD-19)
