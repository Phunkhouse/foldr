# MVP acceptance

Stage 4 (FLD-15): Foldr 0.2.0 (`d752545`) against the MVP requirements in [SPEC.md](SPEC.md), then a seven-day trial.

- **Tests** means automated tests: 126 for the interface and 140 in Rust. File tests use temporary files and disk images.
- **Owner** means confirmed in an installed version, with the entry in [the assumptions register](assumptions.md) or `STATUS.md`. Most of these checks were made in versions before 0.2.0.

## Requirements

| Requirement | Tests | Owner | Left for the trial |
| --- | --- | --- | --- |
| R3 / AC-01 Two panes | Separate navigation and selection, active pane, divider with the keyboard | Browsing | Dragging the divider |
| R4 / AC-02 Navigation | Parent, back and forward, typed path, disks, hidden files, sorting, errors, refresh | Browsing, ⇧⌘G, ⌘R (C-18) | — |
| R5 / AC-03 Saved pairs | Save, open, rename, delete, reorder, missing folders, IDs without paths | Saved pairs | — |
| R6 / AC-04 Copy and move | Conflicts, progress, cancel, partial failures, full disk, disconnected disk, crash recovery, checks before an original is removed | Between panes (C-15, C-17) | A real external disk, a file over 4 GB |
| R7 / AC-05 New folder and rename | Name rules, taken names, nothing replaced, failures | Both (C-18) | — |
| R8 / AC-06 Trash | Items unchanged, failures keep every item, never deletes instead | Put Back (C-14) | A disk with no Trash, if one is at hand |
| R9 / AC-07 Open files | Opening errors | — | Opening files in their default app |
| R10 / AC-08 Session | Tabs, folders, window position, missing folders | — | Tabs, active pane, divider and window after restarting Foldr and the Mac |
| R11 / AC-09 Dragging | Copy, ⌘ to move, invalid places, Esc | In a test copy | Dragging in the installed app |
| R12 / AC-10 Tabs | Open, close, switch, reorder, own history, a pair keeps other tabs | Tabs, reordering (C-18) | — |
| R13 / AC-11 Shortcuts | All listed actions, text editing keeps its own shortcuts | Shortcuts (C-18) | — |
| R17 / AC-13 Finder clipboard | Files in both directions, ⌥⌘V, same rules as copying | Both directions (C-17) | Whether macOS asks for permission (O-09) |
| R18 / AC-14 Sidebar | Places, pins, eject, ⌥ click, drops, folding | Sidebar | Ejecting a real disk |
| R19 / AC-15 Right-click menus | Every menu, duplicate, compress, extract, damaged and dangerous archives | All menus | An archive from Finder with a tagged file |

## Other requirements

| Requirement | Result | Evidence |
| --- | --- | --- |
| NFR-01 Cost | Met: 0 CZK a year | No server, paid service or paid Apple membership. GitHub is free for this public repository. |
| NFR-02 Offline | Expected, not tried | Foldr's own code has no network calls. Try it once with Wi-Fi off. |
| NFR-03 No telemetry | Met, as far as checked | No such code or package. The interface may only talk to the app itself. The installed app, open for 30 seconds with temporary settings, opened no network connections. The separate macOS processes that draw the interface weren't checked. |
| NFR-04 No admin rights | Met | It runs as the normal user. Full Disk Access is optional. Finder moves apps that belong to the system (D-20). |
| NFR-05 Stays responsive | Partly checked | Copies run in the background and 10,000 items sort quickly in tests. Large real folders and long copies are left for the trial. |
| NFR-06 File safety first | Met in tests | Only `file_ops` may change files, and a test checks that. No incident may happen in the trial. |
| NFR-07 macOS ARM64 | Met | The installed app is built for ARM64 only. |
| NFR-08 Few dependencies | Met | Three web packages in the app. Rust packages are pinned. |
| NFR-09 Keyboard and focus | Partly checked | Keyboard tests and visible focus styles. VoiceOver and Reduce Motion are still to check (FLD-19). |
| NFR-12 No remote content | Met | Only the built-in interface can open, and other windows can't use any command. Tests check both. |

R16, NFR-10 and NFR-11 are for sync, which isn't in the MVP.

## Seven-day trial

From 2026-12-28 to 2027-01-03. The owner uses Foldr for everyday file work, with the current file manager ready as a fallback.

**It passes** if there are no critical workflow blockers and no file safety incidents, and the owner could uninstall the current file manager.

- **Critical blocker:** an essential task needs the other file manager.
- **File safety incident:** a file is lost, damaged, replaced without asking or put in the wrong place, or Foldr says something succeeded when it didn't. Stop using Foldr and leave the files as they are until the cause is known.
- **Restart (owner, 2026-12-28):** after a file safety incident, the seven days start again once the fix is installed. Other fixes don't restart them.

### To check once

- [ ] About Foldr shows 0.2.0, and pairs, tabs and Full Disk Access are still there.
- [ ] Copy a large file, ideally over 4 GB, and select something else before it ends. The selection stays and Foldr responds.
- [ ] Copy and move with a real external disk, then eject it in Foldr.
- [ ] Drag files between panes, with and without ⌘, and drag the divider.
- [ ] Open a few files in their default apps.
- [ ] Restart the Mac. Tabs, folders, the divider and the window come back.
- [ ] Use Foldr with Wi-Fi off.
- [ ] Extract a Finder archive that has a tagged file. Foldr says that details are missing.
- [ ] Open a folder with thousands of items.
- [ ] Turn on Reduce Motion, and try the main actions with VoiceOver (FLD-19).
- [ ] Run `pnpm app` beside Foldr. The second copy says that Foldr is already open.

### Result

The trial is running. Findings go to FLD-15, and the result is recorded here.
