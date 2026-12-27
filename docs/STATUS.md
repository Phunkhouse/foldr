# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-12-27 by Claude Code

## Goal

Right-click menus (FLD-22, D-13, R19), in three PRs: 1. native menus with everything Foldr can already do, 2. get info, open with and share, 3. duplicate, compress and extract.

After that, stage 4, personal acceptance (FLD-15): check the installed app against the MVP requirements in [SPEC.md](SPEC.md), then a seven-day trial alongside the owner's current file manager (O-07). It passes with no critical workflow blockers and no file safety incidents. The trial hasn't started. The owner decides when.

## State

- Parts 1 and 2 of the menus are merged (PRs 29 and 30). Part 3 is on `feat/menu-duplicate-archive`: duplicate, compress and extract. Archives are made and extracted in `file_ops/archive.rs`, in the same hidden folder as copies. The `zip` package only reads and writes data, and Clippy rejects its own extract functions.
- The sidebar is merged (FLD-20, PRs 26–28).
- Stages 1–3 are merged (PRs 1–25), except the stage 1 checks the owner postponed to before the first release (FLD-19): Full Disk Access after another update, a real USB drive, Reduce Motion and VoiceOver.
- `aaf623b` is installed in Applications, so part 2 (`e04e33e`) isn't installed yet. It has the same signing identity. The earlier version is in `.local/previous`.
- The owner confirmed in installed versions: browsing, saved pairs, tabs, reordering them, the shortcuts, new folder, rename, Trash and Put Back, the sidebar, the menus from part 1, copying, moving, and copy, paste and ⌥⌘V with Finder. Dragging was confirmed in a test copy (C-14, C-15, C-17, C-18 in [assumptions.md](assumptions.md)).
- How file operations stay safe is in [TECHNICAL_REVIEW.md](TECHNICAL_REVIEW.md) and the `file_ops` module. Foldr refuses to rename on exFAT, or to copy or move there (D-10).
- **Never push** the local branches `feat/stage-1-browsing` and `backup/main-before-noreply`. Their commits include a personal email.

## Next step

The owner reviews and merges part 3, decides when to install it, and tries parts 2 and 3. Then FLD-22 is done. FTP and SFTP come after the trial (FLD-21). When the owner starts the trial, claim FLD-15 and check the MVP requirements. Fix what the owner reports in small PRs.

## Blockers and open questions

- **Vikunja (owner):** decide whether to use email reminders, and test a reminder on a task the agent created.
- **Clipboard:** whether macOS ever asks for permission (O-09). The owner hasn't mentioned a question.
- **CI:** not known whether GitHub allows several automatic retries of the Mac job in a row. The button works.

## Last verified

- Revision: the commit that contains this file. `pnpm verify:web` and `pnpm verify:rust` passed: 114 UI tests and 128 Rust tests.
- In a test copy with temporary folders, in Czech (dark): ⌘D, extracting a good and a damaged archive, compressing two items, and canceling the compression of a 1.5 GB file. This found one flaw, now fixed and covered by a test: extra `._` files from some Mac archives were extracted too.
- Hosted CI: not run yet for this PR. It runs everything, because Rust changed.
- File safety tests use only temporary files and disk images (APFS, case-sensitive APFS, HFS+ and exFAT). They include stopping a separate process by force during copies and moves.
- **Not tested:** VoiceOver, real external disks, files over 4 GB, cloud files that aren't downloaded, power cuts, a disk with no Trash, and speed against the owner's current file manager. For archives also: ones made on Windows, and compressing or extracting on real external disks.
