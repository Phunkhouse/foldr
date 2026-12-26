# Foldr

Foldr is a sleek, minimalist personal dual-pane file manager. The MVP targets macOS on Apple Silicon. Windows 11 x64 and cloud sync are planned for later releases. It is designed for quick navigation, saved directory pairs and safe everyday file operations. The product goal is to replace ForkLift in David Křapka’s daily workflow.

**Status** Product discovery and the Mac technical review are complete. The Mac proof of concept is complete, with some known gaps. The owner approved building the Mac MVP with Tauri. Stage 1, the browsing-only version, is complete except for a few checks. It can't change your files.

- Independent panes and tabs, named workspaces, and local session restoration.
- Copy, move, rename, create folders, native Trash, and open in the default application.
- Offline local file management with no account or backend in the MVP.
- Later: a Windows release and optional sync of workspace names, order and portable preferences through each person's own cloud storage.
- Target of 0 CZK/year in mandatory recurring infrastructure costs. Sync will not rely on servers run by the owner.

## Getting started

You need macOS on Apple Silicon, Xcode or its Command Line Tools, Node 24, pnpm and [Rust](https://rustup.rs). `rust-toolchain.toml` sets the Rust version.

```sh
. "$HOME/.cargo/env"
pnpm install
pnpm verify
pnpm app
```

`pnpm verify` runs every check. `pnpm app` opens Foldr for development. To build and install the app, see the [runbook](docs/runbook.md). For progress, see the [current status](docs/STATUS.md).

## Documentation

- [Specification](docs/SPEC.md): requirements, decisions, scope and open questions
- [Status](docs/STATUS.md): current progress and next step
- [Assumptions](docs/assumptions.md): confirmed facts and assumptions still to check
- [Design](docs/design/README.md): approved direction and open design questions
- [Decision records](docs/decisions/README.md): reasons for important choices, including [personal cloud sync](docs/decisions/0001-use-personal-cloud-for-future-sync.md)
- [Mac technical review](docs/TECHNICAL_REVIEW.md): evidence, recommendation and proof-of-concept plan
- [Proof-of-concept results](docs/POC_RESULTS.md): test results, decisions, gaps and recommendation
- [Implementation plan](docs/IMPLEMENTATION.md): proposed architecture and delivery stages
- [Runbook](docs/runbook.md): how to run, install and roll back Foldr
- [Project instructions](AGENTS.md): rules for coding agents, including the Vikunja task queue

## License

Foldr is source-available under the [PolyForm Strict License 1.0.0](LICENSE.md). You may use it for noncommercial purposes, but not change it or share it. It is not open source.

## Visual references

- [Minimalist Foldr logo](docs/assets/logo.png)
- [Original UI concept screenshot](docs/assets/ui-concept.png)
