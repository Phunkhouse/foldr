# Mac technical review

**Date** 2026-11-29  
**Scope** macOS ARM64 MVP, readiness for Windows, and later personal cloud sync  
**Method** Read-only. Nothing was installed or built, and no file operations were tested.  
**Later update** The owner approved the proof of concept on 2026-11-29 and confirmed that dragging is needed only between Foldr's panes. This page records the review before testing, and some of its open questions have since been answered. For current requirements and decisions, see [SPEC.md](SPEC.md). For newer evidence and design changes, see the [proof-of-concept results](POC_RESULTS.md).

## 1. Recommendation

**Go for a proof of concept, but not for the full app yet.** Nothing found so far blocks a Mac app built with Tauri. The biggest risks are file safety and how macOS's web view handles scrolling and dragging. Documentation can't settle those, so they need testing. Approving the proof of concept does not approve building Foldr.

Evidence labels used in this review:

- **Documented:** stated by official documentation, library source code or the macOS developer files on this Mac.
- **Observed:** checked on this Mac without changing it.
- **Assumption:** likely, but not confirmed.
- **Proposal:** a recommended choice that the owner has not approved.

| Finding | Evidence |
| --- | --- |
| macOS can rename without replacing an existing item, but only on filesystems that support it. | Documented: local `rename(2)` manual and macOS 27.2 SDK |
| The system copy function can include data, permissions, access control lists and extended attributes. Cancelling a recursive copy leaves the items already created. | Documented: local `copyfile(3)` manual and SDK |
| The `trash` library asks Finder to move items by default, which may trigger another permission request. Its other method needs no extra permission, but "Put Back" may be missing on some systems. | Documented: [`trash` 5.4.0 source](https://docs.rs/crate/trash/latest/source/src/macos/mod.rs) |
| By default, every window and web view in a Tauri app can call all of the app's own commands. | Documented: [Tauri capabilities](https://v2.tauri.app/security/capabilities/) |
| Large JSON responses can slow Tauri down. No size limit or benchmark is given. | Documented: [Calling Rust](https://v2.tauri.app/develop/calling-rust/) |
| An ad-hoc signature is tied to one version of the code, so macOS can't reliably recognize a rebuilt app. | Documented: [Apple TN3127](https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements) |
| Rebuilding may make macOS ask for folder access again. | Assumption based on TN3127, which uses microphone access as its example |

This Mac (all observed):

| Item | Result |
| --- | --- |
| System | Apple Silicon, macOS 27.2.1 |
| Developer tools | Xcode 27.2, Node 24.18.0 and pnpm 12.9.1. `rustc` and `cargo` were not on the command path, and there was no `~/.cargo` or `~/.rustup`. |
| Startup disk | APFS, with about 37 GiB free |
| Signing | 0 valid code-signing identities |

Evidence still missing:

- how native renaming, copying, Trash and disk images behave in practice
- WKWebView performance, folder permissions after a rebuild, and VoiceOver
- exFAT, files not downloaded from the cloud, and real cloud providers
- any testing on Windows

## 2. Framework and architecture

### Tauri or Electron

| Topic | Tauri 2 | Electron |
| --- | --- | --- |
| UI | Uses macOS's WKWebView and, later, WebView2 on Windows. Both need testing. | Includes Chromium, so both platforms use the same web engine. |
| File safety | Rust can call the required macOS functions directly. | Node's [`fs` documentation](https://nodejs.org/api/fs.html) says `rename` replaces existing files. That part came from a page summary. No safe alternative was found, but the whole page was not checked, so this is unconfirmed. Native code may still be needed. |
| Trash | Can call the macOS Trash function directly. | Built-in [`shell.trashItem`](https://www.electronjs.org/docs/latest/api/shell). Its macOS method is not documented there. |
| Dragging out | Needs a native add-on such as [`drag-rs`](https://github.com/crabnebula-dev/drag-rs). Its compatibility with current Tauri is unconfirmed. | Built-in `startDrag`, according to a summary of the [`webContents` documentation](https://www.electronjs.org/docs/latest/api/web-contents). |
| Maintenance | Rust and web dependencies. [2.12.7](https://v2.tauri.app/release/) is the newest core version listed. | A new major version every eight weeks, with the [latest three supported](https://www.electronjs.org/docs/latest/tutorial/electron-timelines). |
| Owner's skills | The UI uses familiar skills. Rust is not among the skills listed in product discovery. | JavaScript and TypeScript fit those skills, but any native code would not. |
| Size and memory | Not measured | Not measured |

**Proposal:** use Tauri for the proof of concept. Compare Electron if Tauri fails because of scrolling, dragging, communication between the UI and Rust, or native integration. A macOS file API problem would affect both, so switching frameworks would not fix it by itself. Rust maintenance remains a real cost. Keep that code small and test it thoroughly.

[Tauri's setup guide](https://v2.tauri.app/start/prerequisites/) supports macOS 10.15 or later and requires Rust. Xcode Command Line Tools are enough for desktop development. Check that the installed Xcode works in the proof of concept.

### Smallest architecture

1. **UI:** React and TypeScript show panes, selection, transitions, conflicts and progress. They have no general file or shell access.
2. **Commands:** a small typed set covers listing, opening, planning an operation, starting it, answering a conflict and cancelling. Rust checks every request again.
3. **File operations:** menus, shortcuts and drag and drop all use the same Rust code. It handles one change at a time in the MVP. Listings and copies run away from the UI thread.
4. **macOS code:** a small module handles renaming, copying, Trash, opening files and detecting volumes.
5. **Local data:** portable settings, device paths and session state are saved in separate versioned files. Saves are atomic, and the last valid version is kept as a backup.

Other proposed rules:

- **Paths:** Rust gives each listed item a temporary ID. The UI sends that ID back instead of rebuilding a path. Rust checks that the item still exists and has the same identity. Only "Go to path" accepts a typed path.
- **Large folders:** send small batches and show only visible rows. Use Tauri's [channels](https://v2.tauri.app/develop/calling-rust/) for ordered updates. Animate the visible list as one layer, not thousands of rows.
- **Security:** include all UI files in the app, use a strict content security policy and don't allow remote pages. List app commands with `AppManifest::commands`, and allow only the main window to use the ones it needs. Don't add the general file or shell plugins.
- **Dragging:** use pointer-based dragging between panes, as in the prototype. On Windows, HTML5 dragging requires [Tauri's drop handler to be turned off](https://docs.rs/tauri-utils/latest/tauri_utils/config/struct.WindowConfig.html). Dragging to other apps is outside the MVP and needs its own test, because the two drag methods may conflict.
- **File watching:** watch only visible folders. Refresh after Foldr changes something, when its window becomes active and when the user asks. [`notify` 9.0.0](https://docs.rs/notify/latest/notify/) documents missed network-drive events and other limits, so never rely on events alone for safety.

### Minimal dependencies

Choose and pin exact versions at the start of the proof of concept. Compatibility has not been tested.

| Dependency | Reason |
| --- | --- |
| `tauri`, `tauri-build`, `serde`, `serde_json` | Desktop app, build permissions, typed commands and local data |
| `libc` | macOS rename, copy, file information and disk-flush functions |
| `objc2-foundation`, `objc2-app-kit` | macOS Trash and opening files in their default app |
| `blake3` | Compare copies before removing originals |
| `notify` | Candidate for watching visible folders. Not needed in the proof of concept. |
| React, TypeScript, Vite, `@tauri-apps/api` | UI and communication with Rust |
| `@tanstack/react-virtual` | Candidate for showing only visible rows, if a small custom version isn't enough |
| `@tauri-apps/cli`, `tempfile`, Vitest, Testing Library | Build and test tools only |

Leave out Zustand, animation and translation libraries, the `trash` and `renamore` libraries, databases, and network or cloud libraries. For saved window size and position, compare a small custom solution with Tauri's plugin during the core build.

## 3. Platform evidence

| Area | macOS now | How to get the missing evidence |
| --- | --- | --- |
| Build and launch | Xcode is present. Rust tools weren't found in the places checked. | Build and launch a throwaway app. Rebuild it and launch it again. |
| Signing and permissions | No signing identity. Apple lists [Desktop, Documents and Downloads](https://support.apple.com/guide/mac-help/control-access-to-files-and-folders-on-mac-mchld5a35146/mac) among protected folders. | With the owner's approval, check folder prompts before and after a rebuild without changing files. Test access being denied. Don't require Full Disk Access. |
| Sharing later | Tauri says a [free Apple account can't notarize apps](https://v2.tauri.app/distribute/sign/macos/). The paid program costs [$99 a year](https://developer.apple.com/programs/). Without notarization, a friend may need to use [Open Anyway](https://support.apple.com/guide/mac-help/open-a-mac-app-from-an-unknown-developer-mh40616/mac) and enter their login password. | No action for personal use. If sharing is approved, test on another Mac and don't assume a non-admin user can open the app. The paid program would need separate approval. |
| Local paths | The startup disk uses APFS. Other disks haven't been tested. | Use disposable APFS, case-sensitive APFS and exFAT disk images. |
| Trash and opening files | The macOS Trash function can return the item's new location. Apple's page doesn't explain what happens on a disk without Trash. | Use fixtures to test success, failure and recovery. Check that opening files reports errors. |
| UI | Tested as a browser prototype, not in the native app. | Test WKWebView scrolling, pointer dragging, keyboard use, VoiceOver and Reduce Motion. |

**Windows later:** Tauri uses WebView2, and dragging needs the setting described above. A personal, unsigned build may be blocked by [Smart App Control](https://support.microsoft.com/en-us/topic/what-is-smart-app-control-285ea03d-fa88-4d56-882e-6698afdb7003), which has no exception for individual apps. Electron's [Windows code](https://raw.githubusercontent.com/electron/electron/main/shell/common/platform_util_win.cc) stops a delete if the item wouldn't go to the Recycle Bin. The [`trash` library's Windows code](https://docs.rs/crate/trash/latest/source/src/windows.rs) handles this differently. Nothing found so far prevents a later Windows release, but Foldr still needs Windows file code and tests on a real PC.

## 4. File safety

This section is a proposal, except where it cites documented behavior.

### Core rules

1. **No silent replacement.** Same-disk renames and moves use the macOS no-replace rename. If the disk doesn't support it, stop and explain why. Never check for a name and then use a normal rename. Case-only renames need a separate test.
2. **Plan first, then check again.** Check names, available space, links, special files, same-folder moves and moves into a subfolder. Compare actual file identities, not just path text. Check everything again immediately before each change. Investigate folder-relative system calls and the macOS path-safety flags to reduce the risk of a path changing between steps.
3. **Copy to staging first.** Use a uniquely named staging folder that Foldr creates on the destination disk. Give staged items their final names only with a no-replace rename. If that isn't supported, refuse the copy or move before copying. Never use the system copy options that remove the source or an existing destination.
4. **Verify cross-disk moves.** Compare file hashes, names, folder structure and links. Read both sides again, flush the staged data, then publish the copy without replacing anything. A matching hash can't guarantee that the data survives a power cut or hardware failure.
5. **Remove originals carefully.** Just before removal, check that the source and published copy still match the verified versions. Remove only the files that were verified. Remove a folder only if it is empty, never recursively. If anything changed or was added, keep it and report the result. Another app could still change a file between the last check and removal. Test this, document the remaining risk, and don't claim it is fully prevented.
6. **Never replace Trash with deletion.** Call the macOS Trash function directly and record the returned location. If it fails, keep or find the item and report its actual state. Never permanently delete it instead. "Put Back" may not be available, so test normal recovery in Finder.
7. **Don't follow links during recursive work.** Copy links as links. Refuse sockets, devices and other special files. Foldr can open a linked folder when the user navigates to it.
8. **Be clear about metadata.** For a move, always preserve file contents, names, folder structure, links, modified times and extended attributes, including Finder tags. If the destination can't store one of these, keep the source. Try to preserve permissions, access control lists, creation times and ownership, and report anything lost. Test hard links, sparse files and very large files. Report any change in how they are stored.
9. **Handle cloud files explicitly.** macOS marks files that aren't downloaded as "dataless". Reading one may start a download, but this is an assumption. Run this work in the background and make it cancellable. If the file can't be read, keep the source.
10. **Keep a local recovery record.** Before a transfer, save its stage and the items Foldr created. After a crash, show what was left. Never guess that a source or published item is safe to delete. Remove staging files only after checking that they belong to the operation and the user confirms.

For conflicts, offer **Skip**, **Keep both** and **Cancel**. Don't merge folders or replace items in the MVP. A batch isn't all-or-nothing. Foldr reports each item as completed, skipped, failed, not started, or copied with the original kept.

### What happens when something fails

| Event | Required result |
| --- | --- |
| The target name appears during an operation | Keep both items unchanged and ask again. |
| Cancelled, disk full or disconnected before publishing | Keep the source. Remove staging files only if it is safe. Otherwise, report them. |
| Verification fails | Don't publish the copy. Keep the source. |
| The source changes after verification | Keep the source. If the copy was already published, keep both and say that they may differ. |
| The copy is published but the source can't be removed | Keep the verified copy and everything left in the source. List what was removed and what remains. |
| Cancelled after source removal starts | Finish removing the current selected item, because stopping halfway would leave only a part of a folder. Stop before the next selected item and report the result. |
| Foldr stops unexpectedly | Never resume removal automatically. Check the recovery record against the disk and show the result. |
| Trash fails or isn't supported | Never permanently delete the item. Report where it is, or say that its state is unknown. |
| A folder can't be read | Never remove unread source items. Report which items were completed, failed and not started. |
| The watcher misses a change | File operations check the disk again, so safety doesn't depend on watcher events. |

### Test matrix

Run destructive tests only on generated files in a marked temporary folder or on disposable disk images. The test tool must refuse any other location.

| Area | Cases |
| --- | --- |
| Rename and move | Existing target, target created at the last moment, case-only rename, different Unicode forms, unsupported disk, locked item, source changed during the operation |
| Copy | Empty, large and sparse files, nested folders, hard links, tags and other extended attributes, access control lists, permissions, long names |
| Links and unusual items | Broken, absolute and relative links, link loops, linked parent folders, moving into a subfolder, special files |
| Cross-disk move | APFS and exFAT, corrupted staging file, not enough space, forced disk removal, process stopped at every stage, cancellation before and during source removal, files added during the move, failed source removal |
| Trash | Success, returned location, name already in Trash, manual recovery in Finder, simulated failure, and a disk without Trash if one can be created |
| Batches | Mixed success and failure, skip, keep both, apply to all, cancel and exact final counts |
| App data | Interrupted save, damaged file, newer format, missing folder, and a saved window position on a disconnected display |

Test cloud-only files only after the owner approves a disposable cloud folder. If any case can't be tested, record it as a gap instead of a pass.

## 5. Personal cloud sync and Windows readiness

**Decision:** D-08 uses each person's own cloud storage instead of infrastructure run by the owner. Sync is still outside the MVP.

| Option | Depends on the owner's setup? | Main limits |
| --- | --- | --- |
| **Folder in the user's cloud drive (proposal)** | No server, cloud API or cloud developer project | The provider's desktop app must be installed and working. Each provider needs testing. |
| Google Drive API | Yes. A built-in integration would use a Google Cloud project, normally the owner's. | Foldr would need to handle sign-in and credentials. Apps in Testing that use Drive permissions get [refresh tokens that expire after seven days](https://developers.google.com/identity/protocols/oauth2). The hidden app-data permission is [non-sensitive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), but Google still describes basic app verification. This works only with Google Drive. |
| Foldr's own iCloud storage | Yes. It needs [iCloud entitlements linked to the app](https://developer.apple.com/documentation/xcode/configuring-icloud-services). | Depends on the app's Apple signing identity. This review didn't confirm whether a free account is enough, and no simple Windows option was identified. |

**Proposal:** let the user choose a folder that iCloud Drive, Google Drive or a similar app already syncs. Foldr would have no cloud sign-in, API requests or credentials. The folder depends on the user's provider, not on the owner. Don't claim support for a provider until it has been tested.

- **Google Drive:** [mirrored files](https://support.google.com/drive/answer/13401938) stay available offline. Streamed files need Drive for desktop to be running and may be online only. Recommend mirroring, or making the Foldr folder available offline.
- **iCloud on Windows:** Apple documents a [local iCloud Drive folder](https://support.apple.com/guide/icloud-windows/set-up-icloud-drive-icw0144825a5/icloud) and automatic downloads for files under 1 MB. Foldr's settings files should be much smaller, but this still needs testing.
- **Conflicts:** Google's page doesn't explain how ongoing conflicts are handled. Apple's [file coordination](https://developer.apple.com/documentation/foundation/nsfilecoordinator) helps apps coordinate access, but it doesn't merge changes. Test whether Foldr needs it.

### Proposed sync design

- Each device writes only its own small file and reads the others. This avoids normal conflicts from two devices editing the same file.
- Each change has a counter and a random device ID, and a new counter is higher than any the device has seen. For competing edits, the higher counter wins. If they match, the device ID decides. Computer clocks are not used. The app should explain this rule, because one concurrent edit can replace another.
- Deleting a workspace wins over other edits to it. The deletion record is kept so an old device can't bring the workspace back. Restoring a workspace gives it a new ID. Workspaces missing from a saved order go at the end.
- If a device's own cloud file doesn't match what it last wrote, Foldr stops writing and creates a new device ID. This covers restored or cloned computers. It keeps the existing file and merges its valid changes.
- Foldr ignores conflict copies with unexpected names and tells the user about them. Invalid, oversized or newer files are ignored and never overwritten. A missing file doesn't mean its data was deleted.
- Foldr saves locally first. If cloud files are missing, slow or unavailable, local file management still works. Turning sync off keeps the local settings.
- The files contain workspace names, so they are private but **not end-to-end encrypted by Foldr**. The cloud provider, and anyone with access to the folder, may be able to read them. Recommend a private folder. Synced data must never include paths or trigger file actions.

This should be simpler than building a backend, but provider delays, online-only files and conflict copies still make it **Medium** complexity. Before release, test offline and competing edits, old devices, delayed or missing files, conflict copies, copied device IDs, damaged files and turning sync off. Use two devices for each supported provider.

### Prepare now, without building sync

- Use permanent workspace IDs. Keep portable settings, device paths and session state in separate versioned files. This is enough for adding sync later.
- Keep macOS-specific code in one module. Don't assume `/` separators, valid Unicode or case-insensitive names. Temporary item IDs help here too.
- Keep shortcuts, platform terms and translations in one place. Don't add device IDs, edit counters, deletion records or provider code yet.

## 6. How each requirement will be checked

| Requirement | How it will be checked |
| --- | --- |
| AC-01 dual panes | UI tests for separate selection, scrolling, active pane and divider, plus a check in the native app |
| AC-02 navigation | Rust listing tests, denied and missing folders, volumes, hidden files, changes outside Foldr and refresh after missed watcher events |
| AC-03 saved pairs | Save, restore, rename, delete, reorder and missing-folder tests. Check that IDs don't depend on paths. |
| AC-04 copy and move | All relevant file-safety tests, plus progress, cancellation and exact batch results |
| AC-05 rename and new folder | Name, conflict, case, Unicode, permission and unsupported-disk tests |
| AC-06 Trash | Native fixture tests, recovery in Finder and failures that must not cause permanent deletion |
| AC-07 open files | Open files and folders with native macOS functions, and report simulated failures |
| AC-08 session | Restart, damaged data, missing folders, saved tabs, language and theme, and disconnected display |
| AC-09 drag and drop | Copy, ⌘-move, invalid drop and Esc in the native app, using the same Rust operation as menus |
| AC-10 tabs | Separate histories, reordering, saved pairs that keep other tabs, and restart |
| AC-11 shortcuts | Native Mac keyboard test, including text fields, focus and menus |
| NFR-01 cost | Check dependencies and confirm that no paid service is required |
| NFR-02 offline | Complete the main tasks with networking off |
| NFR-03 no tracking | Check dependencies and network activity for telemetry, ads and analytics |
| NFR-04 no admin access | Run normal tasks from a standard macOS account |
| NFR-05 responsive UI | Test large folders, slow disks and long transfers |
| NFR-06 safety | Every safety test must pass before real files are used |
| NFR-07 Mac build | Build and launch the app on this Apple Silicon Mac, then run the main checks |
| NFR-08 small and maintainable | Review every dependency, command and macOS-specific function |
| NFR-09 accessibility | Keyboard, visible focus, VoiceOver, contrast and Reduce Motion |
| NFR-10 credentials | Not applicable to the MVP or the proposed folder sync. Confirm that no credentials are stored. Recheck if direct cloud APIs are considered. |
| NFR-11 sync access | Not applicable to the MVP. Later, test that sync uses only the chosen folder and keeps within it, including when links are present. |
| NFR-12 remote content | Test the content policy, blocked navigation and command permissions for other windows |

Also check the UI decisions in D-02 and D-07: smooth transitions, Reduce Motion, English by default and optional Czech. AC-12 is deferred. Section 5 covers its later tests.

## 7. Proof of concept and delivery plan

### Scope

Build this in a separate `foldr-poc` folder next to this project. It is throwaway code and won't become the app automatically.

1. **File safety, without a UI:** a small Rust test program covers no-replace renames, staged copies, verified moves, recovery records and Trash. Use generated files and small APFS, case-sensitive APFS and exFAT disk images. Include the cases in section 4 that apply to these operations. Use both Foldr's native calls and controlled failures. Full batch and app-data tests belong to the main build. Stop here if a safety test fails.
2. **Native UI, with test files only:** a minimal Tauri app covers two panes, 10,000 visible-row entries, ordered progress, navigation transitions, pointer dragging, ⌘-move and command restrictions. Check VoiceOver, Reduce Motion, English and Czech. UI file actions work only inside the test folder.
3. **Build and permissions:** launch the app, rebuild it and launch it again. If the owner approves, list one protected folder without changing anything in it, and compare the macOS prompts. Don't grant Full Disk Access.

### Pass criteria

| Area | Required result |
| --- | --- |
| File safety | No data loss or silent replacement, and no permanent deletion if Trash fails. Every reported result matches the files on disk. Repeat the tests for names that appear at the last moment at least 1,000 times on each supported disk. |
| Interrupted moves | Stop the process at every defined stage. Each original file must still exist unless its verified, published copy does. This tests process crashes, not power cuts. |
| Unsupported disks | The app refuses unsafe changes before making any, and explains why. If exFAT isn't supported, the owner must accept that limit or approve more research. |
| Large folders | In 20 release-build runs on this Mac, the first rows appear within 500 ms in at least 19 runs. This is for 10,000 files in a folder that has already been read. |
| Responsiveness | During scrolling, navigation and a transfer, at least 95% of input responses appear within 100 ms. No main-thread task takes longer than 100 ms. The owner also confirms that motion feels smooth. |
| Dragging | Copy, ⌘-move, invalid drop and Esc work in every one of 20 attempts each. |
| Security | Remote navigation and unapproved commands are blocked. No general file or shell access is available to the UI. |
| Build | The app launches from a local build and from a rebuild. Folder prompts are recorded. Repeated prompts are a finding, not an automatic failure. |

The performance limits are proposed targets, not documented platform limits. A safety failure stops the work until it is fixed and retested, or the approach changes. A Tauri-specific failure leads to the same small test in Electron, but only after separate approval. At the end, present the results and recommend go, revise or stop again.

### Permission needed

Approval for the proof of concept would allow:

- installing the stable Rust tools with the official `rustup` installer in the owner's home folder. This may update the shell settings.
- downloading the minimum packages from crates.io and npm, with exact versions recorded
- creating the separate proof-of-concept folder, generated test files and small disposable disk images
- building and running the local test app
- moving only generated test files to the real macOS Trash, then restoring or identifying each one. Never empty Trash.

It does not allow use of real user files, admin access, paid services, Apple or cloud accounts, publishing, changes to security settings, or building the full app. Folder permission tests also need the owner to approve any macOS prompt. If a disk image needs admin access, skip that case and report the gap. Report all installed tools and leftover files. Ask before removing anything that Foldr did not create.

### Delivery after the proof of concept

| Stage | Work | Size |
| --- | --- | --- |
| 0. Proof of concept | Scope above, followed by a new decision | Medium |
| 1. Read-only core | Panes, navigation, saved pairs, opening files, session restore, language and transitions | Medium |
| 2. File operations | Rename, new folder, copy, move, Trash, conflicts and recovery | High |
| 3. Faster workflows | Tabs, shortcuts and dragging between panes | Medium |
| 4. Personal trial | All checks, then seven days alongside the owner's current file manager | Medium plus trial |
| Later: Windows | Windows file operations, shortcuts, build and real-device tests | High |
| Later: sync | Folder-based sync and tests with each provider | Medium |

Save tab data in a suitable format from stage 1, even though the full tab features come in stage 3. Stages 1–4 need approval after the proof of concept. Each later release needs its own approval.

## 8. Owner decisions

| Question | Recommendation |
| --- | --- |
| **Approve the proof of concept?** | Yes, with the limits above. |
| T-01: framework | Test Tauri first. Compare Electron only if Tauri itself fails. |
| T-05: file safety | Use the rules in section 4. Don't include Replace or folder merging. Refuse changes when the disk can't safely avoid replacing a file. |
| Trash | Use the macOS function directly. Accept that "Put Back" may be missing if manual recovery in Finder works. |
| Metadata | Use the required and best-effort lists in section 4. A move may become a copy, with the original kept. |
| T-02–T-04: later sync | Plan for a folder the user chooses, with one file per device. Decide the final design when sync is scheduled. |
| Shortcuts and dragging | Use the Mac shortcuts in the implementation plan. Use ← and → to switch panes when a file list is focused, ⌥⌘V to paste and move, and ⌘ while dragging to move. Test them in the native app. |
| Running and installing | Use Tauri's development mode while building, then a locally built `.app` for personal use. Compare ad-hoc signing with a free Apple development identity only if repeated prompts are a problem. Using an Apple account needs separate approval. |
| Other apps | **Still unanswered:** are dragging to or from other apps, copy/paste with Finder, Quick Look or network drives essential? Dragging needs an answer before the native drag design. All four affect whether Foldr can replace the owner's current file manager. |
| Sorting | Add sorting by name, size and modified date to the MVP requirements. It is in the prototype but hasn't been approved as a requirement. |
