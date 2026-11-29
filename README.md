# Foldr

Foldr is a sleek, minimalist personal dual-pane file manager. The MVP targets macOS on Apple Silicon. Windows 11 x64 and cloud sync are planned for later releases. It is designed for quick navigation, saved directory pairs and safe everyday file operations. The product goal is to replace ForkLift in David Křapka’s daily workflow.

**Status** Product discovery and the Mac technical review are complete. The Mac proof of concept is complete, with some known gaps. The owner approved building the Mac MVP with Tauri. Stage 1, the browsing-only version, comes first.

- Independent panes and tabs, named workspaces, and local session restoration.
- Copy, move, rename, create folders, native Trash, and open in the default application.
- Offline local file management with no account or backend in the MVP.
- Later: a Windows release and optional sync of workspace names, order and portable preferences through each person's own cloud storage.
- Target of 0 CZK/year in mandatory recurring infrastructure costs. Sync will not rely on servers run by the owner.

## Getting started

There is no app to run yet. Setup and run commands will be added with the first app code. Start with the [current status](docs/STATUS.md).

## Documentation

- [Specification](docs/SPEC.md): requirements, decisions, scope and open questions
- [Status](docs/STATUS.md): current progress and next step
- [Assumptions](docs/assumptions.md): confirmed facts and assumptions still to check
- [Design](docs/design/README.md): approved direction and open design questions
- [Decision records](docs/decisions/README.md): reasons for important choices, including [personal cloud sync](docs/decisions/0001-use-personal-cloud-for-future-sync.md)
- [Mac technical review](docs/TECHNICAL_REVIEW.md): evidence, recommendation and proof-of-concept plan
- [Proof-of-concept results](docs/POC_RESULTS.md): test results, decisions, gaps and recommendation
- [Implementation plan](docs/IMPLEMENTATION.md): proposed architecture and delivery stages
- [Runbook](docs/runbook.md): how to run and release Foldr once there is an app
- [Project instructions](AGENTS.md): rules for coding agents, including the Vikunja task queue

## Visual references

- [Minimalist Foldr logo](docs/assets/logo.png)
- [Original UI concept screenshot](docs/assets/ui-concept.png)
