# Assumptions register

This file tracks facts and assumptions that aren't already covered by the requirements in [SPEC.md](SPEC.md). Approving a plan doesn't confirm an assumption. It stays open until the owner confirms it or reliable evidence does.

When an entry changes, update the requirements, rules and tests that depend on it in the same change.

## Confirmed

| Id | Fact or decision | Source and date | Depends on it |
| --- | --- | --- | --- |
| C-01 | The owner wants a sleek, modern and minimalist app and has ruled out Double Commander because of its UI. | Owner, 2026-11-29 | D-02 |
| C-02 | The browser prototype's UI direction feels right to the owner. | Owner, 2026-11-29 | D-02, D-07, [design](design/README.md) |
| C-03 | Dragging files is needed only between Foldr's panes. | Owner, 2026-11-29 | R11, AC-09 |
| C-04 | If Foldr is shared later, sync must not rely on infrastructure run by the owner. | Owner, 2026-11-29 | D-08, AC-12 |
| C-05 | macOS supports no-replace renames only on compatible filesystems. | Local macOS 27.2 manual and SDK, 2026-11-29 | T-05, AC-04, AC-05 |
| C-06 | No-replace renames work on this Mac's main APFS disk, and on regular and case-sensitive APFS disk images. | [Proof of concept](POC_RESULTS.md), 2026-11-29 | T-05, AC-04, AC-05 |
| C-07 | With ad-hoc signing, rebuilding the same code kept the app's signature identity. Changing the code changed it. | [Proof of concept](POC_RESULTS.md), 2026-11-29 | NFR-07, personal installation |
| C-08 | macOS asked for Downloads access on the first run of the original build, and again after a code change and rebuild. Running the same build again didn't cause another prompt. Other folders weren't tested. | Owner and saved timings, 2026-11-29 | NFR-07, personal installation |
| C-09 | The native test app feels good. Real copy drag, ⌘-move, invalid drop and Esc worked. The owner accepted fewer than 20 real tries for each. VoiceOver wasn't checked. | Owner, 2026-11-29 | AC-09, NFR-05, T-01 |
| C-10 | Two test files with different code had the same identity when signed with the local certificate. The second matched the first one's identity requirement. This doesn't prove that macOS keeps file access after an update. | Signing test, 2026-11-29 | D-11 |
| C-11 | Foldr wasn't in the owner's Full Disk Access list. The screen now tells the user to click + and choose Foldr. | Owner's screenshot, 2026-11-29 | D-11 |
| C-12 | The Trash check found access off before the owner turned it on, and on afterwards. After following the setup steps, the owner said it worked. | Owner, screenshot and Foldr's saved state, 2026-11-29 | D-11 |
| C-13 | Full Disk Access stayed on after a Foldr update with changed code, signed with the same local certificate. This was one update on one macOS version. It was O-11. | Owner's screenshot of Settings after installing `4971450`, 2026-12-26 | D-11 |
| C-14 | Items that Foldr moves to the Trash can be recovered in Finder with Put Back. This was the installed app and the Mac's own Trash. Foldr's own tests kept every item after four kinds of Trash failure. A disk with no Trash at all wasn't tested. It was O-03. | Owner, after installing `7cb6826`, 2026-12-26 | T-05, AC-06 |
| C-15 | Copying to the other pane works in the installed app. Real external disks weren't tested. | Owner, after installing `046b3bc`, 2026-12-26 | R6, AC-04 |
| C-16 | Files copied in Finder can be pasted into a small Tauri test app, and the other way round. Names with Czech characters came through, and the pasted files were identical. ⌘V worked both as a key press in the page and as Paste in the Edit menu. It was the first part of O-09. | Owner and the test's log, with generated files, 2026-12-27 | D-09, AC-13 |
| C-17 | In the installed app, moving to the other pane works, and so do copy and paste with Finder in both directions and ⌥⌘V from Finder. Real external disks weren't tested. | Owner, after installing `accbfd9`, 2026-12-27 | R6, R17, AC-13 |
| C-18 | In the installed app, new folder, rename, dragging a tab to another position, Esc during that drag, ⌃Tab, ⌃⇧Tab, ⇧⌘G and ⌘R work. | Owner, after installing `db7fa82`, 2026-12-27 | R7, R12, R13, AC-10, AC-11 |
| C-19 | Finder moves an app that belongs to the system to the Trash when Foldr asks it to. Canceling leaves the app in its folder. This was a test copy with two disposable apps given to `root`, not an app from the App Store. | Owner, and the files on the disk afterwards, 2026-12-29 | D-20, R8 |

## Open

| Id | Working assumption | Depends on it | How it gets confirmed |
| --- | --- | --- | --- |
| O-01 | Tauri can meet the file, performance, dragging and security needs on macOS. The checks run so far passed, but VoiceOver and the gaps in the results remain. | T-01, AC-01, AC-09, NFR-05, NFR-09, NFR-12 | VoiceOver and performance checks in the real app, then the seven-day trial |
| O-05 | Reading a cloud file that isn't downloaded may start a download. | AC-04, NFR-05 | Later test in a disposable cloud folder, after separate owner approval |
| O-06 | A cloud-synced folder the user chooses can provide reliable sync. | D-08, T-02–T-04, AC-12 | Test each provider on two devices when sync is scheduled |
| O-07 | Foldr can replace the owner's current file manager without Quick Look or network drives. | Product success measure, D-09 | Seven-day trial |
| O-09 | macOS never asks for clipboard permission when the user pastes with ⌘V from the Edit menu. Apple documents that a paste started by the user is always allowed. The test app couldn't check this, because macOS already gave it full clipboard access. | D-09, AC-13 | Watch for a question when the owner first pastes in the installed app, and after macOS updates |
| O-10 | The settings panel closing during automated clicks was probably caused by the testing tool, not Foldr. It stayed open when the owner clicked it. The recorded input couldn't be read, so this isn't proven. | Stage 1 UI | Owner's stage 1 check |

## Disproved

| Id | Assumption | What showed it wrong, and when | What changed |
| --- | --- | --- | --- |
| O-02 | No-replace renames work on APFS and exFAT. | [Proof of concept](POC_RESULTS.md), 2026-11-29: they worked on APFS, but exFAT doesn't support them. | APFS support moved to C-06. The owner accepted the exFAT limits in D-10. The test code refuses exFAT renames and moves before making changes. |
