# Foldr technical discovery and implementation plan

**Scope** macOS ARM64 MVP. Windows 11 x64 and cloud sync are deferred (D-06).

**Status** On 2026-11-29, the owner approved stages 1–4 and the design changes in the [proof-of-concept results](POC_RESULTS.md#changes-to-the-proposed-design). Other proposals here still need approval. Product discovery is approved. The [Mac technical review](TECHNICAL_REVIEW.md) is complete. It has the detailed evidence, safety rules and proof-of-concept plan. The owner approved the proof of concept on 2026-11-29. The [results](POC_RESULTS.md) include proposed design changes and checks that are still open. The effort levels and design choices in this document are candidates for validation.

## Feasibility and framework

The initial discovery supports a small desktop proof of concept. File integrity and macOS behavior are the main technical unknowns for the MVP. Windows behavior and personal cloud folder behavior are unknowns for later releases.

| Candidate | Why evaluate it | Evidence needed |
| --- | --- | --- |
| Tauri 2, preferred | One React and TypeScript frontend, OS-provided WebViews, and a small Rust boundary for native operations. | Confirm build, start, rendering, input and native behavior on WKWebView. Review documented WebView2 constraints now and test WebView2 before the Windows release. Validate that the necessary Rust integrations stay small. |
| Electron | Bundled Chromium and a Node.js main process may reduce language and renderer differences. | Compare package footprint, memory, maintenance and suitability of native file APIs. Keep the renderer sandboxed, use context isolation and expose only narrow preload APIs. |

Record the actual trade-offs before selecting Tauri or Electron. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), [Tauri WebView versions](https://v2.tauri.app/reference/webview-versions/), [Electron security](https://www.electronjs.org/docs/latest/tutorial/security).

## Candidate architecture

Use one repository and one application. React and TypeScript with Vite and pnpm own the UI and interaction. Use CSS Modules or SCSS. Start with React state and consider Zustand only if shared state calls for it. Render one native-inspired layout with light and dark appearance, an adjustable split, independent tabs and clear active-pane, selection and focus indicators. Use the [clickable UI prototype](https://claude.ai/artifact/AQCud2KR6ZzHUzrZV8Q8BC) as the main visual and interaction reference, and the [UI screenshot](assets/ui-concept.png) as the original reference. The approved criteria still define the scope. Keep English and Czech UI text in separate typed dictionaries from the start. Do not translate filenames, and do not let the UI language affect path comparison. Prefer CSS and Web Animations to an animation library. Avoid animating large lists row by row. The [approved icon](assets/logo.png) is a raster concept for the project.

Keep typed desktop commands narrow. Put listing, opening, mutation, path validation and platform integrations behind the privileged boundary. Run transfers outside the UI thread, with structured progress, completion and per-item errors. Evaluate a maintained native Trash integration, a native default-app opener and a watcher as needed. Prefer filesystem watching plus explicit refresh where appropriate. Validate watcher failure and large-directory performance before choosing dependencies or virtualization.

Use schema-versioned local JSON with atomic writes and recovery for malformed or interrupted saves. Keep shared settings, device mappings and session state logically distinct. Keep Rust command validation independent of the UI. Bundle the privileged interface locally, restrict Tauri capabilities and CSP, minimize logging, and redact secrets and local paths. Pass native APIs structured arguments and never construct shell commands from filenames or remote configuration. Keep dependency review and CI small. [Tauri capabilities](https://v2.tauri.app/security/capabilities/), [Tauri CSP](https://v2.tauri.app/security/csp/).

## Readiness for later releases

Proposed for the MVP. Prepare for later releases without building Windows features, sync code or a plugin system.

- **Platform code:** Keep macOS-specific file, Trash and opening code in a small module behind the shared desktop commands. Add the Windows implementation when that work starts.
- **Paths:** Let privileged code parse, join and compare paths. Do not assume `/` separators, case sensitivity or valid Unicode names in the UI or IPC format.
- **Shortcuts and labels:** Define shortcuts and platform terms, such as Trash, in one place.
- **Local data:** Give each workspace a stable unique ID. Store portable settings, device paths and session state separately, with a schema version for each. Add device IDs, edit versions and deletion records through a migration when sync is designed.
- **Windows checks:** Once there is code and a repository, consider a Windows compile check in CI if it stays free. It catches build problems but does not prove Windows behavior.

## Personal installation and updates

**Confirmed with the proof-of-concept app (2026-11-29).** Each app version built from different code had a new ad-hoc signature identity. macOS asked for Downloads access for the first build and again after the code change. Running the same build again didn't cause another prompt. Other protected folders weren't tested.

**Decided (2026-11-29).** The owner asked to give access once. Foldr offers Full Disk Access setup before opening folders, and installed versions use a local certificate (D-11). See [decision 0004](decisions/0004-general-file-access-and-local-signing.md). Access stayed on after the first update (C-13). This replaces the earlier plan to accept the prompts and avoid Full Disk Access.

## Platform validation matrix

The macOS column is required for the MVP, except for the personal cloud sync row. The Windows column is for the later Windows release. The personal cloud sync row applies when sync is added.

| Area | macOS ARM64 | Windows 11 x64 |
| --- | --- | --- |
| Build and launch | Local build on Apple Silicon, WKWebView, manual personal install. Verify package form, Gatekeeper and signing constraints. | Native build or appropriate Windows CI runner, WebView2, manual personal install. Verify EXE or MSI choice and unsigned-build behavior. |
| Local paths | Volumes and removable media, permissions, Apple filesystem case behavior and Unicode handling. | Drive letters, local volumes and removable media, case behavior, long and reserved names, locked files and junctions or reparse points. |
| System actions | Finder Trash and default application opening. Validate recovery and unsupported volume behavior. | Recycle Bin and default application opening. Validate recovery and unsupported volume behavior. |
| Interaction | Native keyboard and drag conventions, accessible focus, window and monitor restoration. | Windows keyboard and drag conventions, accessible focus, window and monitor restoration. |
| Personal cloud sync | Validate a chosen folder in each supported provider, including offline use, files that are not downloaded and conflict copies. | Validate the same cases with each supported provider's Windows app. |

Record the exact OS, runtime, architecture, filesystem and result for each check. Smoke-test real target machines. Use a minimal GitHub Actions workflow for repeatable cross-platform checks if helpful. Compare manual packaging options before selecting them.

## Proposed shortcuts to validate

Validate the macOS shortcuts for the MVP. The Windows shortcuts are candidates for the later release.

| Action | macOS candidate | Windows candidate |
| --- | --- | --- |
| New or close tab | Command+T / Command+W | Ctrl+T / Ctrl+W |
| Select all | Command+A | Ctrl+A |
| Copy and paste | Command+C / Command+V | Ctrl+C / Ctrl+V |
| Move and paste | Validate Finder-style behavior | Validate cut and paste conventions |
| Trash or Recycle Bin | Command+Delete | Delete |
| Rename | Return | F2 |
| Open | Command+Down | Enter |
| New directory | Command+Shift+N | Ctrl+Shift+N |
| Go to path | Command+Shift+G | Ctrl+L |
| Switch pane | Validate context-specific shortcut | Validate context-specific shortcut |
| Refresh | Command+R | F5 |

Preserve standard Tab focus traversal and native text editing. Validate the inter-pane drag modifier and its visual affordance independently of keyboard-based moves.

## File operation strategy

- Validate the source and destination at the privileged boundary. Check collisions at commit time, including case-only name changes, and use primitives that fail safely if the target appears concurrently. Detect self-moves and descendant targets even when aliases or links obscure them.
- Apply the same file operation implementation to shortcuts, menus and drops. Show destination and intent before drop. Resolve conflicts explicitly and start with non-destructive defaults. Define the treatment of symlinks, junctions and other reparse points before enabling recursive operations.
- Prefer a native same-volume rename for eligible moves. For cross-volume moves, copy to a staging destination, verify successful creation and required data and metadata integrity, then publish the verified result and remove the corresponding source. If verification fails or removal is unsafe, keep the source. Report the exact state if publishing succeeds and removal fails.
- Define how cancellation, interruption, insufficient space, permissions, locked files, disconnection and partial batches affect each item. Keep existing destinations intact by default and avoid advertising an atomic batch when only individual items can commit.
- Use native Trash on macOS and Recycle Bin on Windows only. Validate recovery in Finder for the MVP and in Windows Explorer for the Windows release. Leave files intact when native trash is unsupported. Report progress and failures accurately and refresh affected panes.
- Test destructive paths only in isolated temporary directories or disposable volumes. Cover cross-volume moves and their interruption, destination collisions, canceled operations, recursive copies, links and cycles, invalid paths, metadata, Unicode, case behavior and partial failures. Test large directories separately for responsiveness.

## Personal cloud sync

**Deferred.** The MVP includes no sync code. D-08 replaces the earlier Neon and dedicated-backend plan.

**Preferred approach.** The user chooses a folder that their cloud provider's desktop app already syncs. Foldr reads and writes small settings files there. It has no Foldr account, server, cloud API or cloud credentials. Validate each provider before saying Foldr supports it.

**Data.** Include only workspace IDs, names and order, portable preferences, appearance, and the device IDs, versions and deletion records needed to merge changes. Use random device IDs, not computer names. Keep folder paths and mappings local. Opening a workspace requires a local action and a local path mapping.

**Conflicts.** Each device writes only its own file and reads the others. Merge changes with deterministic versions, not computer clocks. Keep deletion records so an old device cannot bring back a deleted workspace. A missing, incomplete or unreadable file never means that its data was deleted.

**Safety.** Save locally first. Treat every synced file as untrusted input: limit its size, validate its contents and never use it to open a path or run a command. Do not overwrite newer formats. Keep the last valid local copy. Read cloud files in the background so missing or undownloaded files cannot block startup or file management. Turning sync off keeps local settings.

**Direct APIs.** Google Drive's API and app-specific iCloud storage are not planned because they depend on a developer project or identity. See the [sync comparison](TECHNICAL_REVIEW.md#5-personal-cloud-sync-and-windows-readiness).

## Technical discovery gate

Time-box the initial read-only assessment to about 20 minutes. Bring the owner a single decision package with:

1. A feasibility verdict with verified facts, assumptions, risks, recommendations and evidence gaps.
2. The Tauri versus Electron comparison, recommended architecture and minimal dependency list with reasons.
3. The macOS part of the platform matrix, with evidence or a named plan for gathering it, plus known Windows constraints that affect the framework choice.
4. A filesystem strategy with explicit failure behavior and a temporary-fixture test matrix.
5. A short review showing that the design can support Windows and sync later. A sync design is not required.
6. A verification plan mapped to AC-01–AC-11, AC-13 and the NFRs that apply to the MVP in [the specification](SPEC.md).
7. A minimal proof-of-concept proposal with pass criteria, the staged delivery sequence and rough complexity.
8. Open questions and recommendations for T-01 and T-05, plus the macOS shortcuts and drag modifier, and the developer and personal-install paths.

The proposed proof of concept runs on macOS and uses only temporary directories and disposable volumes. It covers two independently navigable panes using typed IPC, scrolling through 10,000 items with responsive navigation transitions, dragging between panes, renaming without replacement when a conflicting file appears, native Trash success and failure, and an interrupted cross-volume move. It must avoid silent overwrites and permanent deletion in place of Trash. A cross-volume move must keep the source until the copy is verified. If removing the source then fails, keep the verified copy and report the exact state. Any data loss or silent overwrite fails the proof of concept. Fix and retest it, or change the approach, before building more. Request explicit authorization for any test that needs to run a throwaway build, install dependencies or provision a service during technical discovery. Start product implementation only after the owner approves the technical findings and plan.

## Delivery sequence after approval

| Iteration | Scope | Evidence and exit conditions | Relative effort |
| --- | --- | --- | --- |
| 0. Technical proof of concept | The macOS proof of concept described above. | Pass on macOS with temporary fixtures and disposable volumes. Record integration gaps and resolve any architecture blockers. Reuse authorized technical discovery evidence. | Medium |
| 1. Core experience | R3, R4, R5, R9, R10. Deliver local navigation, sorting, saved pairs, opening and persistence. | Verify AC-01–AC-03, AC-07 and AC-08 as applicable. Complete multi-tab restoration with iteration 3. Keep filesystem browsing read-only. Test browsing exFAT, and check each feature with VoiceOver. | Medium |
| 2. Safe file operations | R6, R7, R8. | Verify AC-04–AC-06 and D-10 on macOS. Test copying from exFAT and explain refused actions. Pass destructive-operation fixture tests before using real files. | High |
| 3. Productivity | R11, R12, R13, R17. | Verify AC-09–AC-11, AC-13 and all of AC-08. First run a small clipboard test with generated files. Rust, not the UI, must read and validate paths copied from Finder, and only when the user pastes. Check macOS conventions, accessible focus, drag intent and shared file operations. | Medium |
| 4. Personal acceptance | All MVP R, AC and NFR items. | Check the personal macOS build, run a seven-day trial alongside the owner's current file manager, clear critical workflow or safety blockers and verify the 0 CZK/year target. | Medium plus trial |
| Later: Windows | Windows 11 x64 release. | Verify the Windows column of the platform matrix and the applicable AC and NFR items on a real Windows 11 PC. Repeat the destructive-operation tests with fixtures. | Estimate when scheduled |
| Later: Personal cloud sync | R16. | Validate the supported providers. Verify AC-12, NFR-11, offline and concurrent edits, delayed files, conflict copies, deletion, local mappings and recovery across two devices. Apply NFR-10 if Foldr handles credentials. | Medium, re-estimate when scheduled |

The order of the two later releases is undecided. Full cross-platform AC-12 verification needs both. Get owner approval for the scope and plan before starting either one.

Use frontend tests with Vitest and Testing Library for core interactions, Rust unit and integration tests for file and persistence behavior, and a few desktop smoke tests on macOS. Validate repeated interaction with large lists, long transfers and offline use. Add equivalent Windows and sync tests with those releases. Compare routine workflows with the owner's current file manager during the personal trial.
