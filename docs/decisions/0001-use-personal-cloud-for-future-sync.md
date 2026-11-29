# 0001. Use personal cloud storage for future sync

Date: 2026-11-29  
Status: accepted

## Context

Foldr may sync a few settings between devices later. The earlier plan used a backend run by the owner. If the owner later shared Foldr, a friend would depend on that infrastructure. Sync is not part of the MVP.

## Decision

Each person will use their own cloud storage (D-08). Sync must not rely on infrastructure run by the owner. This doesn't change the personal-use scope in D-05.

Using a cloud-synced folder that the user chooses is a **proposal**, not part of this decision. Final provider support and the data format will be decided when sync is scheduled.

## Alternatives considered

- **Neon or another owner-run backend:** rejected because other users would depend on the owner's infrastructure.
- **Google Drive API:** not planned. A built-in integration would normally depend on the owner's Google Cloud project, and Foldr would need to handle sign-in. Using it would need a new owner decision.
- **Foldr's own iCloud storage:** not planned. It depends on the Apple identity used to sign the app, and no simple Windows option was identified. Using it would need a new owner decision.

## Consequences

- No owner-run server is needed, and file management works without sync.
- Provider delays, conflict copies and files that aren't downloaded need careful handling and testing.
- With a chosen folder, the cloud provider and anyone with access to the folder may be able to read the synced settings. Foldr would not encrypt them end to end.
- Review this decision when sync is scheduled, or if tests show that cloud folders are unreliable. See the [sync comparison](../TECHNICAL_REVIEW.md#5-personal-cloud-sync-and-windows-readiness).
