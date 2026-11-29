# 0002. Build the Mac app with Tauri

Date: 2026-11-29  
Status: accepted

## Context

Foldr needs safe access to macOS file functions, a fast and polished React UI, and a design that can support Windows later (T-01, T-05). The owner tried the native proof of concept, then approved building the Mac MVP.

## Decision

- Use stable Tauri 2.x with Rust, React and TypeScript. Don't use prerelease versions.
- Keep file access and checks in Rust. The UI sends temporary item IDs instead of paths. "Go to path" has its own validated command.
- Use macOS's no-replace rename. If a disk doesn't support it, refuse the change and don't try a less safe method. The exFAT limits are in D-10.
- Use the approved [design changes](../POC_RESULTS.md#changes-to-the-proposed-design) for file safety, the UI, app permissions and tests.

## Alternatives considered

- **Electron:** not tested in a proof of concept. It would keep more of the code in TypeScript and use the same browser engine on each platform. Tauri met the tested requirements, and no Tauri problem made an Electron test necessary. Electron might still need native code for safe file changes.
- **SwiftUI:** not tested. It could feel more native on the Mac, but Windows would need a separate UI.

## Consequences

- The riskiest code is in Rust. Keep it small and test it thoroughly.
- macOS and Windows use different web views, so the UI needs testing on both.
- With ad-hoc signing, macOS may ask for folder access again after a code change. This is confirmed for Downloads.
- Reconsider this choice if a problem caused by Tauri prevents an approved requirement from being met. Changing frameworks needs the owner's approval.

The evidence is in the [proof-of-concept results](../POC_RESULTS.md).
