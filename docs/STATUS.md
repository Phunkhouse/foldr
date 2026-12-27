# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-12-27 by Claude Code

## Goal

Stage 4, personal acceptance (FLD-15): check the installed app against the MVP requirements in [SPEC.md](SPEC.md), then a seven-day trial alongside the owner's current file manager (O-07). It passes with no critical workflow blockers and no file safety incidents. The trial hasn't started. The owner decides when.

## State

- The right-click menus are finished (FLD-22, PRs 29–32). Archives are made and extracted in `file_ops/archive.rs`, in the same hidden folder as copies. The `zip` package only reads and writes data, and Clippy rejects its own extract functions.
- The sidebar is merged (FLD-20, PRs 26–28).
- Stages 1–3 are merged (PRs 1–25), except the stage 1 checks the owner postponed to before the first release (FLD-19): Full Disk Access after another update, a real USB drive, Reduce Motion and VoiceOver.
- The open tab's rounded bottom corners are merged (PR 33), but not installed yet.
- `fix/keep-selection-after-job` fixes FLD-23. When a job finished, its new item was selected even if the user had since selected something else, so ⌘⌫ could take the wrong item. Now each pane counts the user's own choices (`choices` in `pane.ts`), and the new item is selected only if there were none since the job started.
- The other tasks from the audit on 2026-12-27 (FLD-24 to FLD-27) wait in the backlog.
- `fe696d7`, with all the menus, is installed in Applications. It has the same signing identity. The earlier version is in `.local/previous`.
- The owner confirmed in installed versions: browsing, saved pairs, tabs, reordering them, the shortcuts, new folder, rename, Trash and Put Back, the sidebar, all the right-click menus, copying, moving, and copy, paste and ⌥⌘V with Finder. Dragging was confirmed in a test copy (C-14, C-15, C-17, C-18 in [assumptions.md](assumptions.md)).
- How file operations stay safe is in [TECHNICAL_REVIEW.md](TECHNICAL_REVIEW.md) and the `file_ops` module. Foldr refuses to rename on exFAT, or to copy or move there (D-10).
- **Never push** the local branches `feat/stage-1-browsing` and `backup/main-before-noreply`. Their commits include a personal email.

## Next step

The owner reviews and merges the FLD-23 fix, and decides when to install it with the rounded tabs. It should be installed before the trial starts. FTP and SFTP come after the trial (FLD-21). When the owner starts the trial, claim FLD-15 and check the MVP requirements. Fix what the owner reports in small PRs.

## Blockers and open questions

- **Vikunja (owner):** decide whether to use email reminders, and test a reminder on a task the agent created.
- **Clipboard:** whether macOS ever asks for permission (O-09). The owner hasn't mentioned a question.
- **CI:** not known whether GitHub allows several automatic retries of the Mac job in a row. The button works.

## Last verified

- Revision: the commit that contains this file. `pnpm verify:web` and `pnpm verify:rust` passed: 123 UI tests and 131 Rust tests.
- FLD-23 was tested only with interface tests, not in the app window.
- Hosted CI: not run yet for this PR. It skips `rust`, because only `src/` and docs changed.
- File safety tests use only temporary files and disk images (APFS, case-sensitive APFS, HFS+ and exFAT). They include stopping a separate process by force during copies and moves.
- **Not tested:** VoiceOver, real external disks, files over 4 GB, cloud files that aren't downloaded, power cuts, a disk with no Trash, and speed against the owner's current file manager. For archives also: ones made on Windows, and compressing or extracting on real external disks.
