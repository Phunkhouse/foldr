# 0005. Ask Finder to move apps that belong to the system to the Trash

Date: 2026-12-29  
Status: accepted

## Context

Apps from the App Store belong to the system (`root`). Foldr runs as the user, so macOS refuses to let it move them to the Trash. The owner ran into this with an app in Applications. NFR-04 says that normal use needs no admin rights.

## Decision

The owner chose on 2026-12-29 to ask Finder to move these apps (D-20).

- Foldr first uses the Trash itself. It asks Finder only if macOS refuses, and only for an app that belongs to someone else and is on the same disk as the user's home folder. On a disk without a Trash, Finder may offer to delete items for good.
- macOS asks for the password. Foldr never sees it and never runs with admin rights.
- The first time, macOS asks whether Foldr may control Finder. If the user refuses, Foldr explains where to turn it on.
- Foldr then checks the disk and reports what it finds, whatever Finder says.
- Foldr waits up to 10 minutes. After that, it says that Finder may still move the app.
- Foldr is signed with the `com.apple.security.automation.apple-events` entitlement, which macOS requires for this.

## Alternatives considered

- **Only explain the problem and offer Show in Finder:** simpler and needs no permission, but the user has to finish the job in Finder.

## Consequences

- With the permission on, macOS lets Foldr ask Finder to do other things too, not only this. Foldr sends only Finder's `delete` command, which moves items to the Trash, and only from `file_ops/macos.rs`. Clippy rejects the functions that send such requests anywhere else.
- The user can turn the permission off in System Settings → Privacy & Security → Automation. Everything else keeps working.
- Other items that belong to someone else, such as folders, still can't be moved. Decide separately if that is needed.
