# Foldr

Foldr is a sleek, minimalist personal dual-pane file manager. The MVP targets macOS on Apple Silicon. Windows 11 x64 and cloud sync are planned for later releases. It is designed for quick navigation, saved directory pairs and safe everyday file operations. The product goal is to replace ForkLift in David Křapka’s daily workflow.

**Status** Product discovery approved. Technical discovery and owner approval are required before implementation.

- Independent panes and tabs, named workspaces, and local session restoration.
- Copy, move, rename, create folders, native Trash, and open in the default application.
- Offline local file management with no account or backend in the MVP.
- Later: a Windows release and optional sync of workspace names, order and portable preferences through each person's own cloud storage.
- Target of 0 CZK/year in mandatory recurring infrastructure costs. Sync will not rely on servers run by the owner.

## Project documents

- [Product discovery](docs/DISCOVERY.md) covers approved decisions, scope, acceptance criteria and safety requirements.
- [Technical discovery and implementation plan](docs/IMPLEMENTATION.md) covers the proposed architecture, evidence required for approval and delivery sequence.
- [Mac technical review](docs/TECHNICAL_REVIEW.md) covers the evidence, recommendation and proof-of-concept plan.
- [Claude Code handover](CLAUDE.md) defines the next assignment and its approval gate.

## Visual references

- [Minimalist Foldr logo](docs/assets/logo.png)
- [Original UI concept screenshot](docs/assets/ui-concept.png)
