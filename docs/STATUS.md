# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-12-27 by Claude Code

## Goal

Finish stage 3 of the approved Mac MVP (FLD-14). Copy and paste (R17) is merged. On 2026-12-27 the owner agreed to three more PRs, in this order: dragging between panes (R11, AC-09 in [SPEC.md](SPEC.md)), tabs (R12), then reordering tabs and the missing shortcuts (R13). Use small PRs that are easy to review.

## State

- `main` has everything planned for stage 1 (PRs 1–13, merged), and the limit on file changes (PR 14): only `store.rs`, the `file_ops` module and test code may change files. On 2026-12-26 the owner postponed the checks that are left to before the first release (FLD-19): Full Disk Access after another update, a real USB drive, Reduce Motion and VoiceOver.
- The repository is public under PolyForm Strict ([decision 0003](decisions/0003-publish-the-source-under-polyform-strict.md)).
- The `protect-main` ruleset has been active since 2026-11-29. It requires a PR and passing `web`, `rust` and `check` jobs, allows only squash merges, and blocks force pushes and deleting `main`.
- Claude review works. `@claude review` was tested on PR 5 on 2026-12-26 and replied in under a minute.
- PR 15 (merged) is the first of five PRs for FLD-11: new folder and rename. Return renames the selected item in its row, and ⇧⌘N or the button above the list creates a folder. macOS checks the name and renames in one step, so nothing is replaced. If a disk can't do that, such as exFAT, Foldr explains it and changes nothing.
- `1af6911`, with dragging and tabs, was installed in Applications on 2026-12-27, with the same signing identity. The owner tried the tabs there and said to continue. Moving, and copy, paste and ⌥⌘V with Finder (C-17), copying (C-15), Trash and **Put Back** (C-14) were confirmed in earlier versions. The earlier version is in `.local/previous`.
- PR 18 (merged) is part 2 of FLD-11: Trash. ⌘⌫, or the button that appears at the bottom of a pane when something is selected, moves the selected items to the Trash of their own disk. If the Trash fails, Foldr never deletes the item. Items that stay are left selected, with the reason.
- PR 19 (merged) is part 3 of FLD-11: the copy engine. It copies one item into a hidden folder at the destination (`.foldr-copy-…`), checks it, and then gives it its final name in one step that can't replace anything. On the same APFS disk, files are cloned, which is instant and takes no extra space. Otherwise, every file is read again and compared with the original. Foldr refuses to copy onto disks without safe renames, such as exFAT, before changing anything.
- PR 20 (merged) is part 4 of FLD-11: copying in the app. ⇧⌘C, or the button beside Trash, copies the selected items to the folder in the other pane. If names are taken, Foldr asks once: Skip, Keep both (`notes 2.txt`) or Cancel. It shows progress, can be canceled, and reports every result. One copy or move runs at a time.
- PR 21 (merged) is part 5, the last part of FLD-11: moving. ⇧⌘M, or the button beside copy, moves the selected items to the other pane. The shortcut is a **proposal**. On the same disk, a move is one rename that can't replace anything. Between disks, Foldr copies and checks the item first. Then it sets the original aside in a hidden folder (`.foldr-original-…`), checks that nothing changed, not even a tag, and removes only the items it copied. If something changed or can't be removed, the original goes back to its place and Foldr says so. It refuses before copying if the original can't be removed, if a disk has no safe renames (exFAT), or if both panes show the same folder. It doesn't move an item if the other disk can't keep its tags or dates.
- The current PR (`feat/tab-order-shortcuts`) is the last one for stage 3. Tabs can be dragged into another order, or moved with ⌥← and ⌥→ when a tab has keyboard focus. ⌃Tab and ⌃⇧Tab switch tabs, ⇧⌘G goes to a path, and ⌘R refreshes. They work in the active pane, wherever the keyboard is.
- PR 24 (merged) added tabs to each pane. ⌘T or **+** opens one with the same folder, and ⌘W or its close button closes it. The last tab can't be closed, and ⌘W never closes the window while the panes are shown. Each tab keeps its own folder, history, sorting, selection and scroll position. All tabs come back after a restart. Opening a saved pair changes only the open tab in each pane. Only the open tab is watched, so a tab reads its folder again when it opens. An action that finishes after the user changes tabs still belongs to the tab where it started. The format of `session.json` is the same as before.
- PR 23 (merged) added dragging the selected items to the other pane. It copies, or moves while ⌘ is held. A drop on a folder in the list goes inside it, and anywhere else in the list goes to the folder that pane shows. Before the drop, a small label shows the action and the destination, or why the items can't go there. Esc cancels. It runs the same copy, move and conflict code as the shortcuts. For a drop on a folder, the interface sends Rust that item's temporary ID, not a path, and Rust refuses files and apps.
- PR 22 (merged) added the clipboard. ⌘C puts the selected items on it, ⌘V copies them into the active pane's folder, and ⌥⌘V moves them, as in Finder. The owner decided on 2026-12-27 to include moving. ⌘C and ⌘V are the Edit menu's own commands, so they still work on text in text fields. Only Rust reads the clipboard, only when the user pastes, and it checks every path before anything changes. Pasting uses the same copy, move and conflict code as the other shortcuts.
- Recovery (rule 10 in [TECHNICAL_REVIEW.md](TECHNICAL_REVIEW.md)): before copying, Foldr saves the destination and the copy's ID in `copies.json`. For a move, it also saves the originals' folders, because Finder can copy items from several. If it finds a leftover hidden folder when it opens, it offers Move to Trash or Keep. It never deletes the folder itself. Quitting cancels a running copy and waits up to five seconds for the cleanup.
- PRs 16 and 17 (merged) added a workflow that starts the `rust` job again when GitHub had no free Mac, and a button that also restarts a job that is still waiting.
- PR 6 (merged) lets documentation-only changes skip the `web` and `rust` CI jobs, and stopped running CI after merges. The owner decided both on 2026-12-26. The Rust cache already saved on `main` still speeds up PRs, until GitHub deletes it after seven days without use.
- On 2026-12-26 the owner turned on secret scanning and push protection, subscribed to the Foldr project in Vikunja, and confirmed that December's Actions usage was billed at $0.
- The local branch `feat/stage-1-browsing` was the source for the smaller PRs. **Never push it**, because its commits include a personal email.
- `backup/main-before-noreply` is a local backup of `main` from before its commits were changed to the GitHub noreply email. **Never push it.**

## Next step

After the owner merges the current PR, ask whether to install it. Then check AC-08 to AC-11 and AC-13 against the installed app, close FLD-14, and ask about stage 4: personal acceptance, with a seven-day trial alongside ForkLift.

**Disks, 2026-12-26:** exFAT browsing, Czech names, a folder of 1,500 files, live updates and the "isn't connected" message worked. A pane showing a folder inside a disk kept its old list after the disk disappeared, because macOS reports that only for the disk's top folder. PR 13 fixed it: Foldr also watches the list of disks, so panes update when a disk disconnects or connects again. Tested with an exFAT disk image, ejected and forced off. A real USB drive wasn't tested.

On 2026-12-26 the owner confirmed that these work in the installed app: opening a file in its default app, changing pairs, quitting with ⌘Q and reopening, and scrolling a large folder. Speed wasn't measured.

## Blockers and open questions

Owner actions, not confirmed yet:

- **Vikunja:** decide whether to use email reminders, and test a reminder on a task the agent created.

Open questions:

- **CI:** a canceled Mac job made `check` fail, as it should (PR 5). A failing job hasn't been tested yet. Skipping for documentation-only changes worked on GitHub (PR 12).
- **Mac runners:** on 2026-12-26 several CI jobs waited minutes for a GitHub Mac, and several never got one. The owner decided the same day to stay on GitHub's Macs and to retry automatically. All 15 jobs that got a Mac by 18:30 UTC did so within seconds, or after about 5 or 10 minutes, so a new start can find a free Mac sooner than waiting. **Not confirmed:** whether GitHub allows several automatic retries in a row. If not, use the button. Interface-only PRs skip `rust` since PR 10. The first one will be the first test of this on GitHub.

## Last verified

- Command: the parts of `pnpm verify`, run separately: `pnpm build`, `pnpm exec biome ci .`, `pnpm test` and `pnpm verify:rust`
- Revision: the commit that adds tab reordering, on `feat/tab-order-shortcuts`
- Working tree: the documentation was written after the checks
- Result: passed, with 93 UI tests and 100 Rust tests. The copy and move tests use only temporary APFS, case-sensitive APFS, HFS+ and exFAT disk images. The 12 move tests cover contents and all details; refusals before any change; canceling at every step; originals and copies that change or disappear at each step; new items with the old name; a disk that can't keep an attribute; and a separate process stopped by force at six points, always with one complete copy left. Removing any of eight protections made a test fail.
- Moving in the real app: the release build of `c4149ef`, before a small review fix, with temporary files and a disk image. ⇧⌘M, the button, Keep both, a tag, and a 1.6 GB file worked. The app was stopped by force while it removed a folder of 6,000 files: all 6,000 were in the copy, and 3,034 originals were still in the hidden folder. The message about that when Foldr opens again wasn't seen on screen, because the Mac was in a full-screen app. Automated tests cover it.
- Clipboard in the real app: on 2026-12-27 the owner pressed the shortcuts in the release build of `fa2ff4b`, with temporary files and a separate clipboard: copy and paste, Keep both for a taken name, and moving a folder with ⌥⌘V. The files on disk were right afterwards. Copy and paste with Finder worked in both directions in a small test app (C-16).
- Reordering and shortcuts in the real app: on 2026-12-27, in the release build with temporary files. Dragging a tab, ⌃Tab, ⌃⇧Tab, ⇧⌘G and ⌘R worked. Esc during a tab drag and ⌥← and ⌥→ are covered only by automated tests.
- Tabs in the real app: on 2026-12-27, in the release build with temporary files and a session saved in the old format. ⌘T, ⌘W down to the last tab and twice more, separate folders, scroll position and selection, and a restart with 11 tabs worked. **Not tested:** VoiceOver.
- Dragging in the real app: on 2026-12-27, in the release build with temporary files. Scripted drops on the list and on a folder copied the files there, and a drag within one pane did nothing. The owner then confirmed copying, moving with ⌘, Esc, scrolling at the edge of the list and dragging several files. The files on disk were right afterwards.
- **Clipboard not tested:** whether macOS ever asks for clipboard permission (O-09). The owner didn't mention a question.
- **Moving not tested:** real disks, files over 4 GB, cloud files that aren't downloaded, and power cuts. An app that has a file open could still write to it at the last moment, and Foldr can't prevent that.
- Copy speed, in a debug build with disk images: 1,500 small files took 0.3 seconds on the same disk and 0.6 seconds to another one.
- **Copying not tested:** real disks, files over 4 GB, very large folders, cloud files that aren't downloaded, and power cuts.
- Copying in the app: the interface was seen in a browser with made-up files, in both languages and themes. Rust tests cover every answer to a name conflict, names taken during a copy, partial failures, canceling, and a separate process stopped by force in the middle of a copy. On 2026-12-26 the release build (`9278bc6`, before two small review fixes) was tested with temporary files and a disk image: a name conflict with Keep both, a 2.6 GB copy with progress (the result was identical), canceling, closing the window during a copy, and stopping the app by force. After that, Foldr offered the leftover when it opened, and Move to Trash worked. Nothing was left behind in the other cases. The ⇧⌘C shortcut is covered only by automated tests.
- **Trash not tested:** a disk that has no Trash at all.
- Rename and new folder: seen in a browser with made-up files, in both languages and themes. **The owner hasn't confirmed them in the real app yet.**
- Retry workflow: the merged button for failed jobs ran on GitHub, and the new script restarted a waiting job on PR 17, which got a Mac within seconds. The new button worked for a waiting job on PR 18. Several automatic retries in a row are not tested yet.
- File limit: Clippy rejected each of the 113 listed functions in a temporary file, and an exemption in ordinary code failed the test.
- Real app, on `bf6fb1e` (the app code is the same): the release build, with a temporary home folder whose Trash was blocked. The access screen appeared before any folder, **Check again** and **Not now** worked, and Settings showed that access is off.
- Real app, on `dbec426`: the release build with a disk image. Both panes let go of the disk and opened it again by themselves. This was seen in the folders Foldr had open, not on screen, because the window was on another Space.
- Installer: used for the real install above. Other cases were tested in a temporary folder, with the real certificate. A first install and an update worked. When it failed or was stopped halfway, the earlier version came back. If backing up failed, the older backup and the installed app were kept. It refused to install while Foldr was open, and to replace a different app or a link.
- Hosted CI: passed on PR 24. The current PR is checked on GitHub.
- Not run: `pnpm app`, **Open System Settings** and **Show Foldr in Finder** in this version, and the postponed checks (FLD-19)
