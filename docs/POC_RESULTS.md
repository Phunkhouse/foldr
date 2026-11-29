# Mac proof-of-concept results

**Date** 2026-11-29  
**Mac** Apple Silicon, macOS 27.2.1, Rust 1.100.1, Tauri 2.12.7  
**Code and evidence** `foldr-poc`, a separate throwaway folder next to this project. Logs are in `foldr-poc/evidence`.

## Recommendation

**Outcome:** the owner approved building the Mac MVP (stages 1–4) and the design changes below on 2026-11-29. See [decision 0002](decisions/0002-build-the-mac-app-with-tauri.md).

**Go: build the Mac MVP with Tauri, if the owner approves it.** The file-safety tests and automated native tests passed after the problems below were fixed and the tests were rerun. The owner said the native test app felt good. The real drag checks worked, and the folder permission check is complete. Nothing so far suggests that Electron needs testing. This recommendation doesn't approve the app or cover the gaps below. VoiceOver must be checked during stage 1, and copy and paste with Finder needs a small test before it is built.

**Main limit: exFAT.** The owner accepted this limit for the MVP (D-10). exFAT doesn't support the safe rename that Foldr relies on. With the current design, Foldr refuses to rename items on exFAT, move items to or from it, or copy items onto it. Tests covered renaming and moving in both directions. Copying onto exFAT uses the same check as moving onto it, but wasn't tested separately. Copying from exFAT wasn't tested. Browsing exFAT wasn't tested in the native app.

## Results

| Pass criterion | Result | Evidence |
| --- | --- | --- |
| File safety | **Passed on APFS** | Final run: 81 passed, 0 failed, 2 gaps. It covered the main disk, plus regular and case-sensitive APFS disk images. |
| Names that appear at the last moment | **Passed on APFS** | 6,000 close races (2,000 per disk): 0 files replaced. In the same test, an unsafe rename replaced 3,050 files, which shows that the test can detect the problem. |
| Interrupted moves | **Passed** | The process was stopped at 11 stages for each of 3 APFS disk pairs (33 times). No original was lost. This doesn't test power cuts. |
| Trash failures | **Passed in 3 real cases** | Read-only parent folder, locked item and read-only disk. Every original stayed in place. macOS said the read-only disk didn't have a Trash. |
| Unsupported disks | **Passed. Owner accepted the exFAT limit.** | exFAT renames and moves were refused before anything changed. |
| Large folders | **Just passed** | In 19 of 20 launches, the first rows appeared within 500 ms (target: at least 19). The median was 74 ms, but one launch took 530 ms for an unknown reason. An earlier build passed 20 of 20. |
| Responsiveness | **Passed** | The owner said the app felt good. All 118 scripted key presses appeared within 35 ms. No main-thread pause was longer than 100 ms. 5,000 progress messages arrived in order. 0 of 578 measured scrolling frames were missing rows. The test copy took only about one second. |
| Dragging | **Passed, with a lower target accepted by the owner** | Scripted: 80 of 80 passed, 20 for each type. The owner confirmed that real copy, ⌘-move, invalid drop and Esc worked, and accepted fewer than 20 real tries for each. The exact number of tries wasn't recorded. Claude's one real copy drag also worked. |
| Security | **Passed** | This was tested before adding the approved Downloads count command. Every blocked action was refused. A local test server received no requests from the app, only the test's own check. |
| Build and permissions | **Passed, with a limit** | The app built, rebuilt and opened. Rebuilding the same code kept its signature identity. Changing the code changed it. The owner confirmed that macOS asked for Downloads access on the first run of the original build and the changed build (waits of 3.5 and 1.8 seconds). The second run of each took about 0.015 seconds. Only the item count was returned. Other protected folders weren't tested. |
| Language and reduced motion | **Partly checked** | English and Czech switched correctly, and filenames stayed the same. The app's reduced-motion option stopped the animation. The macOS setting wasn't tested. |
| Accessibility | **Incomplete** | macOS accessibility tools could see the visible rows and their names. They appeared as plain text, so VoiceOver's list and selection announcements are untested. Check them during stage 1. |

The test app bundle is about 12 MB. Its memory use wasn't measured.

## Problems found and fixed

The final build passed the relevant tests again after these fixes.

1. **Full disk could freeze a copy.** The first copy callback told macOS to continue after an error, so the failed write repeated forever. Foldr must stop at the first error and keep its cause.
2. **Newer files needed more protection.** A new version saved between the last check and removal could have been lost. The test code now moves each original aside without replacing anything, checks that exact item and then removes it. If it changed, the code tries to put it back. Otherwise, it keeps and reports the set-aside item. Tests confirmed that a new version saved by replacing the file, just before or after this step, is kept. Another app that still has the old file open could write to it after the check. That small risk remains and wasn't tested.
3. **Two reports were wrong.** One said "done" when a new file had taken the original's name. Another said nothing was left on a disconnected disk. After reconnecting it, the staging folder was still there. Foldr now reports the new file and says that a staging folder may remain.
4. **Very fast scrolling showed missing rows.** React drew new rows one frame late. Rows now update in the same frame, with more rows ready above and below the visible area. Both test speeds then had no missing rows.
5. **Animations could overlap.** Starting a new navigation now cancels the previous animation.

Two test problems were also fixed: the first race test was too one-sided, and one keyboard check expected the wrong change.

## Known gaps

- **Safety test gaps (2):** items moved to Trash on exFAT were found intact but not restored, because safe restore isn't supported there. The blocked Trash folder case couldn't run because that disk already had one.
- **Disks and files:** real USB and network drives, files over 4 GB, iCloud or OneDrive files that aren't downloaded, power cuts and hardware failures
- **Finder and recovery:** restoring from Trash by hand in Finder, and an in-app recovery screen. Tests checked recovery records and restored APFS test files with code, not Finder.
- **App behavior:** a transfer longer than about one second in the app, controls for conflicts, cancellation and groups of files, and automatic refresh when files change
- **Mac use:** detailed trackpad scrolling measurements, the full set of shortcuts, VoiceOver, the macOS Reduce Motion setting, and a standard (non-admin) account
- **Added after the main tests:** copy and paste with Finder
- **exFAT:** browsing it in the app, and copying from it
- **Later releases:** Windows and personal cloud sync

## Changes to the proposed design

The owner approved these changes on 2026-11-29:

- Add the set-aside check and the copy error fix to the file-safety rules. If a disk disconnects, never report that nothing was left behind.
- Call macOS Trash directly and use the location it returns. Show its error if Trash isn't available.
- Update visible rows in the same frame as scrolling, keep one screen of extra rows ready on each side, and animate the visible list as one layer.
- List every app command, allow each window only the ones it needs, and have the UI send temporary IDs instead of paths. "Go to path" still needs its own validated command.
- Expect new folder permission prompts after each code change while using ad-hoc signing. See [personal installation and updates](IMPLEMENTATION.md#personal-installation-and-updates).
- Pin stable Tauri 2.x versions. On 2026-11-29, the newest versions returned by the Rust package tool for `tauri`, `tauri-build` and `libc` were prereleases.
- Keep the race, process-stop, full-disk, disconnected-disk and Trash failure tests for the real app.

## Owner checks and decisions

Completed on 2026-11-29:

- **Hands-on check:** the test app felt good. Real copy drag, ⌘-move, invalid drop and Esc worked. VoiceOver wasn't checked.
- **Folder permission check:** the owner approved the Downloads count and confirmed one prompt for each build. The results are in `foldr-poc/evidence/downloads`. No names were shown or saved, and nothing in Downloads was changed.
- **exFAT:** the limits are accepted for the MVP (D-10).
- **MVP scope:** sorting and copy and paste with Finder are added. Quick Look and network drives stay out (D-09).

## Build approval

On 2026-11-29, the owner approved the Mac MVP plan, stages 1–4, and the design changes above. Start with stage 1, which only browses files. Complete its checks before starting stage 2. Approval to build doesn't cover creating a GitHub repository, pushing, paid services or Apple accounts.

## What's left on the Mac

- `foldr-poc` uses 3.5 GB, including 2.4 GB of test files and disk images.
- Rust is installed in `~/.rustup` (478 MB) and `~/.cargo` (195 MB). Shell settings weren't changed.
- pnpm also keeps downloaded packages in its usual shared store.
- No test disks are attached. No test items were in the main Trash after the final safety run. FoldrPoC may still have permission to access Downloads. The owner can remove it in System Settings > Privacy & Security > Files & Folders. The final safety run used a test Trash on a disposable exFAT disk image. Its two items are still inside that image.
