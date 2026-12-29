# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-12-29 by Claude Code

## Goal

Stage 4, personal acceptance (FLD-15): check the installed app against the MVP requirements in [SPEC.md](SPEC.md), then a seven-day trial alongside the owner's current file manager (O-07). It passes with no critical workflow blockers and no file safety incidents. The owner started the trial on 2026-12-28. It ends on 2027-01-03. The requirement check, the owner's checks and the rules are in [acceptance.md](acceptance.md).

## State

- `feat/thumbnail-view` is waiting for the owner's review: the second of three PRs for FLD-35 (D-18). Each tab shows the list or thumbnails (`thumbnails` in `pane.ts`, saved in `session.json`). `src/layout.ts` places the items of both views, so selection, scrolling, renaming, dragging and grouping share the same code, and only rows near the screen are drawn. `src/shorten.ts` fits names in two lines. The `picture` command takes a thumbnail width, which Rust limits to 64–224 points. The interface keeps up to 64 MB of pictures. Its version is 0.11.0.
- Small previews in the list are finished (PR 51). Rust gives an item a preview mark only if its contents are on this Mac (`browse.rs`). The interface loads four at once and skips rows that were scrolled away (`src/pictures.ts`). The owner confirmed them in the installed app on 2026-12-29.
- App icons are finished (FLD-34, PR 50). A link to an app or another package counts as what it leads to (`Found` in `browse.rs`). Safari's link is recognized by a flag that only macOS can set, and is listed as an ordinary app. The owner confirmed them in the installed app on 2026-12-29.
- The settings window is finished (FLD-33, PR 49). It may use only the commands in `capabilities/settings.json`. The main window saves only whether its sidebar is folded, and follows the rest (`src/prefs.ts`). Foldr sets its own menu bar (`app_menu.rs`). The owner confirmed it in the installed app on 2026-12-28.
- Pair icons and colors are finished (FLD-32, PR 48). The picker is in `PairPicker.tsx` and the shapes in `PairLook.tsx`. Rust saves only their names (`Look` in `library.rs`). The owner confirmed them in the installed app on 2026-12-28.
- The new icons are finished (FLD-31, PR 47): different ones for the Mac's own disk and external disks, six redrawn sidebar icons, and a picture for each file type (`icons.tsx`, `fileType.ts`). The owner confirmed them in the installed app on 2026-12-28. Not tested with a network disk.
- The title bar buttons are finished (FLD-30, PR 46). One set acts on the active pane (`PaneTools.tsx`). The active pane draws them there with a React portal, so its state, menus and shortcuts stay in `PaneView.tsx`. The path row measures its names and shows as many folders as fit (`useFitting` in `PathBar.tsx`). The owner confirmed them in the installed app on 2026-12-28.
- Sorting and grouping are finished (FLD-29, PRs 44 and 45). The owner confirmed them in the installed app on 2026-12-28. The list keeps its old order until the details are read (`shown` in `pane.ts`). Groups are made in `src/sort.ts`, and kinds are put into general groups by their macOS type (`type_group` in `platform/apps.rs`). Files keep their last opened date themselves. For folders and apps, Foldr asks Spotlight.
- FLD-28 is finished (PRs 42 and 43): the folded sidebar opens over the panes on hover, keyboard focus or dragging items over it (`src/unfold.ts`). The owner confirmed it in the installed app.
- The right-click menus are finished (FLD-22, PRs 29–32). Archives are made and extracted in `file_ops/archive.rs`, in the same hidden folder as copies. The `zip` package only reads and writes data, and Clippy rejects its own extract functions.
- The sidebar is merged (FLD-20, PRs 26–28).
- Stages 1–3 are merged (PRs 1–25), except the stage 1 checks the owner postponed to before the first release (FLD-19): Full Disk Access after another update, a real USB drive, Reduce Motion and VoiceOver.
- FLD-23 to FLD-26 are merged (PRs 34–38): a finished job keeps the user's selection, only one open copy can use a settings folder, keeping a leftover forgets only that one, and archives keep the macOS download mark. Extract says when it leaves out tags or resource forks. Date and size formatters are reused, so 75 rows take about 0.15 ms instead of 3.9 ms (Node on the owner's Mac). Folder requests are numbered, so a slow folder the user already left can't replace the item IDs of the list on screen (`replace_entries` in `registry.rs`).
- All tasks from the audit on 2026-12-27 are finished (FLD-23 to FLD-27). macOS now asks each time the signing key is used (PR 39).
- App versions are merged (PR 40). Each install has its own version, commit and Git tag ([runbook](runbook.md#versions)).
- 0.10.0 (`7ccf772`) is installed in Applications, with the same signing identity. The earlier version, 0.9.0, is in `.local/previous`. The tags `v0.2.0` to `v0.10.0` are on GitHub. After each install, the agent publishes the new tag (owner, 2026-12-28).
- The owner confirmed in installed versions: browsing, saved pairs, tabs, reordering them, the shortcuts, new folder, rename, Trash and Put Back, the sidebar, all the right-click menus, copying, moving, and copy, paste and ⌥⌘V with Finder. Dragging was confirmed in a test copy (C-14, C-15, C-17, C-18 in [assumptions.md](assumptions.md)).
- How file operations stay safe is in [TECHNICAL_REVIEW.md](TECHNICAL_REVIEW.md) and the `file_ops` module. Foldr refuses to rename on exFAT, or to copy or move there (D-10).
- **Never push** the local branches `feat/stage-1-browsing` and `backup/main-before-noreply`. Their commits include a personal email.

## Next step

Review and merge the thumbnail view, then install 0.11.0 when the owner says so. After that, FLD-35 ends with the size slider (64 to 224 px, also ⌘+ and ⌘−, saved for each tab). At 224 px, the 64 MB for pictures holds only about 100 of them, so check scrolling there. The owner uses Foldr daily and goes through the list in [acceptance.md](acceptance.md#to-check-once). Fix what the owner reports in small PRs. On 2027-01-04, record the result with the owner. FTP and SFTP come after the trial (FLD-21).

## Blockers and open questions

- **Vikunja (owner):** decide whether to use email reminders, and test one. FLD-15 has a reminder for 2027-01-04 at 9:00.
- **Clipboard:** whether macOS ever asks for permission (O-09). The owner hasn't mentioned a question.
- **CI:** not known whether GitHub allows several automatic retries of the Mac job in a row. The button works.

## Last verified

- Revision: the commit that contains this file. `pnpm verify:web` passed with 193 UI tests, and `pnpm verify:rust` with 162 Rust tests. After they ran, only documents changed.
- Thumbnail view, in a test copy with temporary files: photos, a PDF, a video, links, an app, very wide, tall and tiny images, long names, both views side by side, arrow keys, range selection, End, Page Up, going to the other pane, ⌘1 and ⌘2, renaming, dragging a photo onto a folder's thumbnail, 3,000 photos, narrowing a pane while scrolled, grouping by kind, sorting by size and date, light in English, dark in Czech, and saved views after a restart. Foldr's main process used about 90 to 115 MB of memory. The interface's own process wasn't measured. Not tested in the app: a file that is only in the cloud, the smallest window, and VoiceOver.
- Small previews, in a test copy with temporary files: photos, a PDF, a 96 MB video, a link to a photo, very wide, tall and tiny images, damaged files, selected rows, light and dark, a file changed while listed, and fast scrolling in a folder with 3,000 photos. The rows on screen had their previews within a second, and the interface used about 85 MB of memory. Two fixes came after this and have only automated tests: a link gets a preview by the type of the file it leads to, and previews are sharp on displays that aren't Retina (GitHub's Mac found this; also tested on the owner's Mac with no screen available to the tests). Not tested in the app: a real file that is only in the cloud (the rule and the mark have automated tests), a slow external disk, and VoiceOver.
- App icons, in a test copy: the Applications folder, light and dark, links to apps, a broken app, and opening Safari and a linked app. Not tested in the app: updating an app while it is listed, and VoiceOver.
- Settings window, in a test copy with temporary files: the menu in English and Czech, ⌘ and comma, Escape, ⌘W, every setting in both windows, light and dark, access off and unknown, a save error, moving it, and closing the main window with settings open. The main window's position was saved. Not tested in the app: access on, Open System Settings, a restart with the new settings, and VoiceOver.
- Pair icons, in a test copy: pairs saved in the old format, the picker from the menu and the panel, a new pair, the arrow keys, Escape, the folded and open sidebar, a restart, light, dark and Czech. Not tested with VoiceOver.
- Title bar buttons, in a test copy with temporary files, light in English at 1201 × 760 and 1158 × 760: moving the window by the empty part of the title bar, the sort menu's position, Back, Parent folder and Refresh in the right pane, the New folder panel, and no outline around the list after a click. With the built interface and made-up folders in a browser: dark, Czech, the folded sidebar, long Czech names, and 720 × 440 with the narrowest pane. Not tested: VoiceOver.
- Grouping, in a test copy with temporary files: every field, the submenu from the button and from the column headers, sorting inside groups, End, the rename field, turning grouping off, saved grouping for each tab after a restart, and dragging to the other pane and onto a folder in a grouped list. Light in English at 1158 × 760, dark in Czech at 720 × 440. Not tested in the app: VoiceOver, and a folder in a disk that Spotlight hasn't indexed after the fix for its false last opened date (tested in Rust).
- Sort menu, in a test copy with temporary files: the menu from the button and from the column headers, sorting by size, kind, tags, last opened and added, tag colors, and saved sorting for each tab after a restart. Not tested in the app: created, and folders and apps with real Spotlight dates.
- Reading a folder of 10,000 files took at most 0.1 s with any sorting. With 1,000 subfolders, last opened took 0.5 s (development build, internal disk).
- FLD-28, in a test copy with temporary files at 720 × 440: opening and closing with the pointer, also past the window's left edge and when switching apps, opening a place, the pair menu, renaming, the pairs panel, arrow keys, and dropping a file on a place. Dark in English, light in Czech. Not tested in the app: Reduce Motion, and reaching the sidebar with Tab.
- Signing key, 2026-12-28: no app is always allowed to use it. `codesign` waited for an answer before signing.
- The 0.3.0 install: right version and commit, valid signature, same identity as before, and the installed app equals the built one. For 0.2.0, in a disposable copy, the installer refused uncommitted changes and a changed app with the same version. Not tested: the version in the About window.
- PR 35, in a test copy with temporary settings: a second copy shows the message in Czech, changes nothing in the settings folder, and closes with OK or Quit. After the first one closes, or is stopped by force, Foldr opens normally.
- FLD-23 was tested only with interface tests, and the second part of FLD-24 only with Rust tests. FLD-25 and FLD-26 were tested with both, and FLD-25 with archives made by `ditto`. None was tested in the app window.
- Hosted CI: passed for PRs 42, 43 and 45 to 50, with every job, and for PR 51. The agent didn't check it for PR 44. Not known yet for the thumbnail view.
- File safety tests use only temporary files and disk images (APFS, case-sensitive APFS, HFS+ and exFAT). They include stopping a separate process by force during copies and moves.
- **Not tested:** VoiceOver, real external disks, files over 4 GB, cloud files that aren't downloaded, power cuts, a disk with no Trash, and speed against the owner's current file manager. For archives also: ones made on Windows, and compressing or extracting on real external disks.
