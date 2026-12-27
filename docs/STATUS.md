# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-12-27 by Claude Code

## Goal

Right-click menus (FLD-22, D-13, R19), in three PRs: 1. native menus with everything Foldr can already do, 2. get info, open with and share, 3. duplicate, compress and extract.

After that, stage 4, personal acceptance (FLD-15): check the installed app against the MVP requirements in [SPEC.md](SPEC.md), then a seven-day trial alongside the owner's current file manager (O-07). It passes with no critical workflow blockers and no file safety incidents. The trial hasn't started. The owner decides when.

## State

- Part 1 of the menus is merged (PR 29). Part 2 is on `feat/menu-info-open-share`: get info, open with and share. Rust finds the apps and opens the file, so the UI never sees where an app is.
- The sidebar is merged (FLD-20, PRs 26–28).
- Stages 1–3 are merged (PRs 1–25), except the stage 1 checks the owner postponed to before the first release (FLD-19): Full Disk Access after another update, a real USB drive, Reduce Motion and VoiceOver.
- `aaf623b` is installed in Applications, with the same signing identity. The earlier version is in `.local/previous`.
- The owner confirmed in installed versions: browsing, saved pairs, tabs, reordering them, the shortcuts, new folder, rename, Trash and Put Back, the sidebar, the menus from part 1, copying, moving, and copy, paste and ⌥⌘V with Finder. Dragging was confirmed in a test copy (C-14, C-15, C-17, C-18 in [assumptions.md](assumptions.md)).
- How file operations stay safe is in [TECHNICAL_REVIEW.md](TECHNICAL_REVIEW.md) and the `file_ops` module. Foldr refuses to rename on exFAT, or to copy or move there (D-10).
- **Never push** the local branches `feat/stage-1-browsing` and `backup/main-before-noreply`. Their commits include a personal email.

## Next step

The owner reviews and merges part 2 and decides when to install it. Then build part 3, which creates files, so it needs its own safety tests in `file_ops`. FTP and SFTP come after the trial (FLD-21). When the owner starts the trial, claim FLD-15 and check the MVP requirements. Fix what the owner reports in small PRs.

## Blockers and open questions

- **Vikunja (owner):** decide whether to use email reminders, and test a reminder on a task the agent created.
- **Clipboard:** whether macOS ever asks for permission (O-09). The owner hasn't mentioned a question.
- **CI:** not known whether GitHub allows several automatic retries of the Mac job in a row. The button works.

## Last verified

- Revision: the commit that contains this file. `pnpm verify:web` and `pnpm verify:rust` passed: 113 UI tests and 110 Rust tests.
- In a test copy with temporary folders, in English (light) and Czech (dark): the menus for a file, a folder and empty space, the list of apps, opening a text file in the default app and in one chosen with Other…, get info from the menu and with ⌘I, and opening and closing the share menu. Nothing was actually shared. This found one bug, now fixed: clicking "Open with" itself closed the menu.
- Hosted CI: not run yet for this PR. It runs everything, because Rust changed.
- File safety tests use only temporary files and disk images (APFS, case-sensitive APFS, HFS+ and exFAT). They include stopping a separate process by force during copies and moves.
- **Not tested:** VoiceOver, real external disks, files over 4 GB, cloud files that aren't downloaded, power cuts, a disk with no Trash, and speed against the owner's current file manager.
