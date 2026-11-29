# Assumptions register

This file tracks facts and assumptions that aren't already covered by the requirements in [SPEC.md](SPEC.md). Approving a plan doesn't confirm an assumption. It stays open until the owner confirms it or reliable evidence does.

When an entry changes, update the requirements, rules and tests that depend on it in the same change.

## Confirmed

| Id | Fact or decision | Source and date | Depends on it |
| --- | --- | --- | --- |
| C-01 | The owner wants a sleek, modern and minimalist app and has ruled out Double Commander because of its UI. | Owner, 2026-11-29 | D-02 |
| C-02 | The prototype's UI direction feels right to the owner. | Owner, 2026-11-29 | D-02, D-07, [design](design/README.md) |
| C-03 | Dragging files is needed only between Foldr's panes. | Owner, 2026-11-29 | R11, AC-09 |
| C-04 | If Foldr is shared later, sync must not rely on infrastructure run by the owner. | Owner, 2026-11-29 | D-08, AC-12 |
| C-05 | macOS supports no-replace renames only on compatible filesystems. | Local macOS 27.2 manual and SDK, 2026-11-29 | T-05, AC-04, AC-05 |

## Open

| Id | Working assumption | Depends on it | How it gets confirmed |
| --- | --- | --- | --- |
| O-01 | Tauri can meet the file, performance, dragging and security needs on macOS. | T-01, AC-01, AC-09, NFR-05, NFR-12 | Proof of concept |
| O-02 | No-replace renames work on this Mac's APFS disks and on exFAT. | T-05, AC-04, AC-05 | Proof of concept with disposable disks |
| O-03 | Direct native Trash calls allow recovery in Finder and never permanently delete an item after a failure. | T-05, AC-06 | Proof of concept with generated files |
| O-04 | Rebuilding an ad-hoc signed app may make macOS ask for folder access again. | NFR-07, personal installation | Proof of concept, with the owner's approval for protected-folder prompts |
| O-05 | Reading a cloud file that isn't downloaded may start a download. | AC-04, NFR-05 | Later test in a disposable cloud folder, after separate owner approval |
| O-06 | A cloud-synced folder the user chooses can provide reliable sync. | D-08, T-02–T-04, AC-12 | Test each provider on two devices when sync is scheduled |
| O-07 | Foldr can replace ForkLift without Finder copy/paste, Quick Look or network drives. | Product success measure, AC-04 | Owner to decide, then check in the seven-day trial |
| O-08 | Sorting by name, size and modified date is needed in the MVP. | AC-02 | Owner to decide |

## Disproved

None yet.
