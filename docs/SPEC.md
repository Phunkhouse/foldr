# Project specification

**Product owner** The repository owner  
**Approved by the owner** 2026-11-29

This file is the only source for Foldr's requirements. It replaces `docs/DISCOVERY.md`, which is still in Git history, and keeps the same IDs.

- **Decided** (owner, 2026-11-29): D-01–D-11.
- **Confirmed requirements** (owner, 2026-11-29): R1–R13, R16–R17, AC-01–AC-13 and NFR-01–NFR-12. Text that says "evaluate" or "validate" describes work still to do, not a confirmed choice.
- **Technical decisions** (owner, 2026-11-29): T-01 and the Mac approach for T-05 are covered by [decision 0002](decisions/0002-build-the-mac-app-with-tauri.md). T-05 still needs testing in the app.
- **Proposal or open question:** T-02–T-04, and everything else in [the technical review](TECHNICAL_REVIEW.md) that the owner hasn't approved.
- Other facts and assumptions, with their status, are in [the assumptions register](assumptions.md).

## Purpose and users

The owner has used a paid file manager for about three years. The essential workflows are two independent file browsers side by side, quick restoration of favorite directory pairs, and routine file management between those directories. Foldr is a lightweight personal desktop file manager for those workflows. The owner knows React, TypeScript, modern CSS, SCSS and pnpm and expects AI-assisted development with Claude Code.

- **R1** Release on macOS first. The MVP build target is macOS ARM64. Windows 11 x64 is planned for a later release.
- **R2** Target **0 CZK/year** in mandatory recurring infrastructure costs for personal use. Local work must be available offline without an account or a running backend.
- **Primary success metric** The owner can uninstall their current file manager without losing functionality essential to the daily workflow.
- **Validation** Restore a saved pair in one interaction. Compare routine operations with the same tasks in the owner's current file manager. Verify local operation offline. Run a seven-day trial alongside it with zero critical workflow blockers or file safety incidents.

### Background

The original feasibility assessment supports a small prototype after technical approval. Product uncertainty is low because the owner already uses the workflow. The main MVP engineering risks are file integrity and macOS behavior. Windows behavior and safe sync are risks for later releases. Effort estimates remain provisional until the technical proof of concept. Staying with the current file manager and trying Double Commander or DualCommander were considered. Exact workflow parity for saved directory pairs in those alternatives remained unverified. The owner later ruled out Double Commander because of its UI and wants a sleek, modern and minimalist app. The owner approved the Foldr MVP.

## Scope

The current scope is the macOS ARM64 MVP. Windows 11 x64 and personal cloud sync come later.

### Decisions

| ID | Decision |
| --- | --- |
| D-01 | Core file management stays local-first and available offline. User files stay on the device. Optional settings sync is deferred (D-06) and will use each person's own cloud storage (D-08). The MVP has no account or backend. |
| D-02 | Use sleek, modern, native-inspired minimalism with a single frontend. Favor readable, dense file lists, responsiveness, keyboard navigation and platform conventions. Support light and dark appearance. Use short, smooth transitions for navigation and state changes. They must not delay input and must respect the system's reduced-motion setting. Keep decoration restrained. |
| D-03 | A workspace has a stable identity and user-defined name. It stores the active left and right directories only. Each device maps those directories locally. |
| D-04 | Dragging between panes copies by default. A platform-appropriate modifier changes the operation to move. Show the action and destination before drop. |
| D-05 | Distribute for personal use only. Use manual installation. Commercial distribution, subscriptions, licensing, public onboarding and app-store submission are out of scope. |
| D-06 | Release on macOS first. Defer Windows 11 x64 and cloud sync, but keep the design ready to add them. The order of those later releases is undecided. |
| D-07 | Use English as the default UI language, with Czech as an option in settings. |
| D-08 | When sync is added, each person uses their own cloud storage, such as iCloud Drive or Google Drive. Sync must not rely on infrastructure run by the owner, so Foldr could be shared with a friend later. This replaces the dedicated backend. It does not change the current personal-use scope in D-05. |
| D-09 | Add sorting by name, size and modified date (AC-02), and copy and paste with Finder (AC-13), to the MVP. Keep Quick Look and network drives out. |
| D-10 | Accept the exFAT limits for the MVP because exFAT doesn't support the safe rename Foldr uses. Foldr must refuse to rename items on exFAT, move items to or from it, or copy items onto it. It must explain why before changing anything. Copying from exFAT and browsing it must be tested before they are supported. |
| D-11 | Before opening any folders, offer to set up Full Disk Access once, so macOS doesn't ask about each folder. The user turns it on in System Settings. Explain what it includes, and let the user skip it and still use Foldr. Sign installed versions with the same free local certificate. See [decision 0004](decisions/0004-general-file-access-and-local-signing.md). |
| D-12 | Add one sidebar for both panes, with saved pairs (moved from the title bar), favorites and locations (R18). Decided by the owner on 2026-12-27 in FLD-20. |
| D-13 | Add right-click menus for items, empty space, favorites, pairs and disks (R19). The owner approved their contents on 2026-12-27 in FLD-22. |
| D-14 | Add sorting by kind, last opened, created, added and tags to D-09, with a sort menu, and then grouping by the same fields except name. The owner approved the design on 2026-12-28 in FLD-29. |
| D-15 | Move the panes' buttons to the title bar, as one set that acts on the active pane, so that paths have the full width of a pane. The owner approved the design on 2026-12-28 in FLD-30. |
| D-16 | Open settings from the Foldr menu (⌘,), in a small window of their own, instead of a panel in the title bar. The menu bar follows Foldr's language. The owner approved the design on 2026-12-28 in FLD-33. |
| D-17 | Show each app's own icon in the lists, and list Safari as an ordinary app, although macOS keeps only a hidden link to it in Applications. Other links to apps count as apps too, but keep the arrow. Renaming, moving, copying and Trash still act on the link, never on the app it leads to. The owner approved the design on 2026-12-28 in FLD-34. |
| D-18 | Show small previews of images, PDFs and videos in the list, and add a thumbnail view with adjustable sizes. Files that are only in the cloud keep the icon of their type and get a cloud mark. A preview never downloads them. Quick Look and other built-in viewers stay out of the MVP (D-09). The owner approved the design on 2026-12-28 in FLD-35. |
| D-19 | Typing in a file list selects the first item whose name starts with the typed text, as in Finder. It doesn't filter the list or look inside folders. Requested by the owner on 2026-12-29. |
| D-20 | Move apps that belong to the system, such as those from the App Store, to the Trash by asking Finder. macOS asks for the password, and Foldr never sees it. Decided by the owner on 2026-12-29 ([decision 0005](decisions/0005-ask-finder-to-trash-system-apps.md)). |

### Outside the MVP

Deferred to later releases: Windows 11 x64 and cloud settings sync. The items below have no planned release.

FTP, SFTP and remote filesystem clients, file-content synchronization, advanced search, built-in viewers (small previews are in, D-18), archive management beyond compressing and extracting zip files (R19), bulk renaming, permanent deletion, external-app drag and drop, custom shortcut remapping as an MVP requirement, plugins, public account management, auto-updates absent a demonstrated need, commercial distribution and enterprise infrastructure.

## Important workflows and requirements

The MVP covers R3–R13 and R17–R19 on macOS. Windows-specific criteria apply to the later Windows release. R16 / AC-12 applies when sync is added. For AC-03, the MVP stores workspace identities separately from this device's paths. Setting up paths for synced workspaces is part of AC-12.

### R3 / AC-01 — Independent dual panes

- Display two independently navigable file browser panes.
- Provide an adjustable divider.
- Clearly indicate the active pane.
- Navigation and selection in one pane must not change the other.
- Each pane supports independent selection and scrolling.

### R4 / AC-02 — Directory navigation

- Navigate into directories.
- Navigate to parent directories.
- Navigate backward and forward.
- Enter an absolute filesystem path.
- Access available local volumes.
- Toggle hidden files.
- Sort by name, size, kind, modified, last opened, created and added date, and tags, from the column headers or a menu (D-09, D-14). Folders come first, and items without a value last. When a field has no column of its own, the last column shows it.
- Group by the same fields except name, from the menu (D-14). Each group has a heading with a count. Sorting applies inside the groups, and sorting by the same field also orders the groups. Folders have their own first group by size and kind. Items without a value are in the last group. An item with several tags is only under its first one. Each tab keeps its own sorting and grouping.
- Display understandable errors when a directory is unavailable or inaccessible.
- Refresh directory contents after relevant filesystem changes.

Evaluate native filesystem watching rather than continuous polling.

### R5 / AC-03 — Saved directory pairs

- Save the currently active left and right directories as a named workspace.
- Restore both directories with one interaction.
- Rename, delete and reorder workspaces.
- Persist workspace identities independently of filesystem paths.
- Handle missing directories without silently removing the workspace.
- Support independent path mappings on each device.

Saving a workspace must not include inactive tabs.

### R6 / AC-04 — Copy and move

The exFAT limits in D-10 apply.

- Copy and move individual files, multiple selected files and directories.
- Support transfers between panes and between local volumes.
- Support recursive directory operations.
- Display progress for long-running operations.
- Allow cancellation where technically safe.
- Provide explicit conflict resolution.
- Report partial failures accurately.
- Refresh affected directory listings.

Never silently overwrite existing files.

Never delete the source of a cross-volume move before successful destination verification.

### R7 / AC-05 — Rename and create directory

The exFAT rename limit in D-10 applies.

- Create a directory within the active location.
- Rename selected files and directories.
- Validate names according to platform-specific rules.
- Detect existing destination names.
- Preserve the original item when an operation fails.

Bulk renaming is out of scope.

### R8 / AC-06 — Native Trash / Recycle Bin

- Move selected items to the operating system's native Trash or Recycle Bin.
- Items remain recoverable using Finder or Windows Explorer where supported.
- Display an understandable error when the volume does not support native trash operations.
- Never silently fall back to permanent deletion.

Permanent deletion is excluded from the MVP.

### R9 / AC-07 — Open files

- Double-click opens a file using the operating system's default application.
- Double-clicking a directory navigates into it.
- Opening failures are communicated to the user.
- Do not implement custom file viewers.

### R10 / AC-08 — Session persistence

Restore the following after restarting the application:

- Open tabs.
- Active tabs.
- Current directories.
- Active pane.
- Pane divider position.
- Window geometry.
- Relevant local preferences.

Handle missing directories and invalid window positions gracefully.

Session state remains device-specific.

### R11 / AC-09 — Drag and drop

- Support dragging individual and multiple selected items between panes.
- Copy by default.
- Move when the appropriate modifier is held.
- Visually communicate the destination and intended operation.
- Reject invalid destinations.
- Reuse the same validated file operation implementation as other copy and move actions.

Dragging files into external applications is not required for MVP acceptance.

### R12 / AC-10 — Independent tabs

- Each pane maintains its own tab collection.
- Open, close, activate and reorder tabs.
- Each tab maintains independent directory and navigation state.
- Persist open tabs across application restarts.
- Workspace activation changes the active directory in each pane without discarding unrelated tabs.

### R13 / AC-11 — Keyboard shortcuts

Provide platform-aware shortcuts for:

- Creating and closing tabs.
- Selecting all items.
- Copying, moving and pasting.
- Renaming.
- Moving items to the native Trash.
- Opening files and directories.
- Creating directories.
- Navigating to a path.
- Switching active panes.
- Refreshing directory contents.

Respect native text editing shortcuts and accessible focus navigation.

Evaluate appropriate macOS and Windows conventions.

Custom shortcut remapping is not mandatory for MVP.

### R17 / AC-13 — Copy and paste with Finder

- Copy selected items in Foldr and paste them in Finder.
- Copy items in Finder and paste them in Foldr.
- Move the copied items instead with ⌥⌘V, as in Finder (owner, 2026-12-27).
- Pasting in Foldr uses the same validated file operations and conflict rules as other copies and moves.

### R18 / AC-14 — Sidebar

- Show one sidebar for both panes with three sections: Pairs, Favorites and Locations.
- Favorites are Home, Desktop, Documents, Downloads, Pictures, Applications and folders the user pins.
- Locations are iCloud Drive and local disks, with their free space. Disks that can be ejected have an eject button. macOS ejects every disk on the same device, so say which ones can be unplugged. Never eject during a copy or move. Tabs on an ejected disk go to the home folder.
- A pair opens in both panes. A place opens in the active pane, or in the other pane with ⌥ click.
- Dropping files on a place copies them there, or moves them with ⌘, under the same rules as dragging between panes (R11).
- The sidebar can be folded to icons. Resting the pointer on it or reaching it with the keyboard then shows the full sidebar over the panes. The panes don't move. It folds again when the pointer or keyboard leaves, but stays open for its menu, the pairs panel and renaming a pair (owner, 2026-12-28, FLD-28). Dragging items over it opens it too (confirmed by the owner, 2026-12-28).

Every favorite can be removed, also the standard ones, and added again. This choice and pinned folders stay on this device.

### R19 / AC-15 — Right-click menus

- Right-clicking an unselected item selects it first. On a selected item, the menu acts on the whole selection.
- Items: open, open with another app (one file), get info (one item), share, open in a new tab (folders), add to or remove from Favorites (folders), copy or move to the other pane, Trash, rename (one item), copy, paste (into the folder, for a folder) and show in Finder.
- Empty space: new folder, paste, add the open folder to Favorites or remove it, get info about it, and show it in Finder.
- Favorites and disks: open, open in the other pane or a new tab, show in Finder, and remove or eject.
- Pairs: open, rename, change the icon and color, replace with the open folders, and remove.
- Actions that can't be used now are dimmed. Menus use the same validated commands as shortcuts and dragging.
- Get info shows the kind, size, location and modified date. A folder shows how many items it has instead of a size. ⌘I does the same for the selected item, or the open folder.
- Open with lists the apps macOS suggests, with the default one first, and can open any other app.
- **Duplicate** (⌘D) copies the selected items beside themselves under the next free names, such as `notes 2.txt`.
- **Compress** makes one zip archive beside the items: `name.zip` for one item, `Archive.zip` for several. Foldr reads the whole archive again before giving it its name, and says so if tags or resource forks can't be kept. If any item has the macOS download mark, the archive gets it too. If the marks differ, it gets one that the user hasn't approved yet.
- **Extract** replaces Compress for one `.zip` file. One item keeps its own name; several go into a new folder named after the archive. Foldr refuses damaged archives, passwords, other formats, and paths that lead outside the folder. Links are kept as links, and nothing is written through them. Items from a downloaded archive keep the macOS download mark. If the archive holds tags or resource forks, Foldr says that they weren't extracted and that the archive still has them (owner, 2026-12-27).
- Duplicate, compress and extract can be canceled, never replace anything, and leave the originals unchanged. Like copying, they don't work on exFAT and FAT disks.
- **Copy path** puts the path of the selected items, or of the open folder, on the clipboard as text: for a terminal, as a full path, as a URL, only the name, or with Windows backslashes. The version for a terminal can be pasted into a zsh or bash command, whatever characters the name has. The owner asked for this on 2026-12-27.
- Quick Look stays out (D-09).

### R16 / AC-12 — Cross-device settings synchronization (deferred)

Not part of the MVP. These requirements apply when sync is added.

Synchronize:

- Workspace identities.
- Workspace names and ordering.
- Portable application preferences.
- Appearance preferences.

Keep local:

- Absolute directory paths and device-specific mappings.
- Open tabs and navigation history.
- Window position and geometry.
- Any authentication credentials.
- Local filesystem content.

Acceptance criteria:

- A user can connect both devices to the same storage in their own cloud.
- A workspace created on one device becomes available on the other.
- Missing local directory mappings can be configured independently.
- Renaming or deleting a workspace propagates between devices.
- Offline changes are preserved and synchronized after reconnection.
- Conflicting changes are resolved deterministically or explicitly surfaced.
- Synchronization failures never block local file management.
- Turning off sync or losing access to the cloud storage does not silently delete local settings.
- No file contents, directory listings or absolute local paths are included in sync data.
- Sync does not depend on infrastructure run by the owner.

### Non-functional requirements

- NFR-01: Zero mandatory recurring infrastructure costs.
- NFR-02: Fully functional local filesystem operations offline.
- NFR-03: No telemetry, advertising or behavioral analytics.
- NFR-04: No administrative privileges for normal usage. Moving an app that belongs to the system to the Trash is the exception: Finder does it after macOS asks for the password (D-20).
- NFR-05: Long-running operations must not block the UI.
- NFR-06: Filesystem safety takes priority over convenience.
- NFR-07: Functional macOS ARM64 build for the MVP. A functional Windows 11 x64 build is required for the later Windows release.
- NFR-08: Minimal dependencies and maintainable architecture.
- NFR-09: Accessible keyboard interaction and visible focus states.
- NFR-10: Secure storage of any authentication credentials Foldr handles. Applies if sync needs them.
- NFR-11: Sync may access only cloud storage the user has chosen or authorized. Any direct cloud API requests must be authenticated and authorized. Applies when sync is added.
- NFR-12: No remote content may obtain privileged filesystem access.

## Data and trust boundaries

| State | Contents |
| --- | --- |
| Shared configuration | Stable workspace IDs, names and ordering, portable application and appearance preferences, schema version and sync revision. Custom shortcuts may be considered if remapping is introduced. |
| Device configuration | Workspace mappings and absolute left and right paths, device identity and platform-specific preferences. |
| Local session | Open and active tabs, active pane, directory and navigation history, selections, divider position and window geometry. |
| Credentials | The MVP has none. If sync needs any, keep them in native secure storage. Local file operations remain available without sync. |

The MVP has no sync and makes no cloud API requests. When sync is added, only the shared configuration may be written to the user's cloud storage. Sync data never includes file contents, directory listings or local paths. These limits apply to Foldr's sync, not to files the user chooses to copy into a cloud folder. Synced settings may update portable preferences and workspace metadata. Require a local user action before opening a mapped workspace or invoking any privileged filesystem command.

### Filesystem safety

- Use non-destructive conflict defaults. Replace files or directories only after an explicit user choice. Report partial results accurately.
- Use native Trash or Recycle Bin. If unavailable, report the error and leave the originals intact.
- Verify the destination and required data integrity before removing a source in a cross-volume move. Handle interrupted operations and cancellation so data can be recovered.
- Cover recursion, destination conflicts, disk exhaustion, restricted or locked items, symbolic links, junctions and reparse points, directory cycles, moves into descendants, Unicode, case sensitivity, long paths, invalid names, relevant metadata and disconnected volumes.
- Keep the UI responsive and make errors and progress easy to find. Test destructive operations exclusively against isolated temporary fixtures. Use real files only after the safety checks pass.

## Technical approach

On 2026-11-29, the owner approved Tauri, the Mac MVP plan and the proposed design changes. See [decision 0002](decisions/0002-build-the-mac-app-with-tauri.md).

- [Implementation plan](IMPLEMENTATION.md): approved delivery stages, plus architecture and checks.
- [Mac technical review](TECHNICAL_REVIEW.md): evidence, safety rules and the proof-of-concept plan. The owner approved the proof of concept on 2026-11-29, then separately approved building the app after seeing the results.
- [Proof-of-concept results](POC_RESULTS.md): test results, gaps, recommendation and the remaining owner checks.
- The app uses Tauri 2, Rust, React, TypeScript, Vite and pnpm. The commands are in [AGENTS.md](../AGENTS.md). Settings are stored in three versioned files: `settings.json` (portable pairs and preferences), `device.json` (this Mac's folder paths) and `session.json` (open folders and window position). The proof of concept is throwaway code in a separate `foldr-poc` folder.

## Known limitations and risks

- Proof-of-concept file-safety tests passed on APFS. VoiceOver and the other gaps in the [results](POC_RESULTS.md#known-gaps) remain untested.
- exFAT has the limits in D-10.
- With ad-hoc signing, changing the code made macOS ask for Downloads access again. Installed versions now use a local certificate (D-11), and access stayed on after the first update (C-13).
- Full Disk Access covers more than the user's regular files. Foldr's file safety rules matter even more when it is on.
- Copy and paste with Finder wasn't part of the proof of concept.
- No cloud provider or Windows behavior has been tested.

## Planning and open questions

### Technical questions

| ID | Candidate or question |
| --- | --- |
| T-01 | Validate Tauri 2 on macOS against Electron. Choose the smallest safe desktop stack that can also support Windows later. |
| T-02 | Deferred with sync. A folder chosen by the user in their own cloud storage is the preferred approach. Validate it with the chosen providers on macOS and Windows. |
| T-03 | Deferred with sync. Validate folder access, provider setup, files that are not downloaded, offline use, disconnection and privacy. Direct cloud APIs need a new owner decision. |
| T-04 | Deferred with sync. Validate separate files for each device, merging, conflicts, deletion records and recovery after delayed or concurrent edits. |
| T-05 | Validate safe file operations on macOS: renaming without replacement, native Trash, cross-volume verification, metadata, conflict choices and recovery from failures. |

### Product questions

- **Moving with the clipboard** (decided by the owner, 2026-12-27): it is part of the MVP. ⌥⌘V in Foldr moves the copied items, as in Finder. AC-13 includes it.
- **Dragging** (confirmed by the owner, 2026-11-29): dragging is needed only between Foldr's panes.

### Starter pack choices

Decided by the owner on 2026-11-29:

- MVP profile with one `pnpm verify` command. CI must not cost any money. CI started Budget-conscious, which skips drafts. **Decided** by the owner on 2026-12-10: switch to Standard CI, which checks every PR update, because the repository is public and its standard runners are free.
- **Decided** by the owner on 2026-12-10: the repository is public under the PolyForm Strict License 1.0.0. It allows noncommercial use, but not changes or sharing. It is not an open-source license. See [decision 0003](decisions/0003-publish-the-source-under-polyform-strict.md). Standard GitHub-hosted runners are free for public repositories. While it was private, CI could use GitHub's included $12 a month.
- Claude PR review from the starter pack is used. It was added on 2026-12-26 and replaces the earlier decision to leave it out.
- Vikunja is the only backlog.
- Next.js, Discovery, legal planning, and scalability and cost planning are not used. Reconsider them if Foldr is shared, sold, or adds a server, accounts or paid services.

## Design

The approved name is **Foldr**. The logo choice is [icon **#1**](assets/logo.png), the top-left design from the latest six-icon grid, with overlapping blue folders on a light tile. The [original UI screenshot](assets/ui-concept.png) is the original visual reference. The owner approved the direction of the [clickable UI prototype](https://claude.ai/artifact/AQCud2KR6ZzHUzrZV8Q8BC) and asked for smoother transitions and the language options in D-07. The prototype uses made-up files and is not evidence of native behavior or file safety. The approved criteria define feature scope. See [the design source of truth](design/README.md).

Source: [Posouzení osobní aplikace](chatgpt-conversation://6b0c25f0-eb98-83ed-bf03-ea1082cab4cc).
