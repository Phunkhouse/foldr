# Foldr handover for Claude Code

**Product owner** David Křapka  
**Product discovery** Approved on 2026-11-29  
**Current scope** macOS ARM64 MVP. Windows 11 x64 and cloud sync are deferred (D-06). Future sync uses each person's own cloud storage (D-08).  
**Current assignment** Technical discovery only  
**Implementation approval** Pending

Read [Product discovery](docs/DISCOVERY.md) first. It defines decisions D-01–D-08 and requirements R3–R13 and R16, with acceptance criteria AC-01–AC-12 and non-functional requirements NFR-01–NFR-12. Use [Technical discovery and implementation plan](docs/IMPLEMENTATION.md) as the starting point, then read the completed [Mac technical review](docs/TECHNICAL_REVIEW.md). Reopen a product decision only if you have concrete evidence and the owner agrees to reconsider it.

## Technical discovery assignment

Act as a senior desktop engineer and test the assumptions behind the proposed plan. Time-box initial investigation to about 20 minutes of active work. Cite primary technical documentation for material claims and distinguish documented behavior, local observations, unverified assumptions, proposed choices and actual blockers.

Produce the evidence listed in the implementation plan. It must cover framework choice, the smallest maintainable architecture and dependencies, macOS compatibility, safe file operations, design readiness for Windows and sync later, MVP criteria traceability, a minimal proof of concept, a sequenced implementation plan with rough complexity, and the decisions the owner needs to make. When sync is scheduled, validate a folder chosen by the user in their own cloud storage. Do not use owner-run infrastructure for sync. Direct cloud APIs need a new owner decision.

The initial investigation is read-only. Propose the scope and success criteria for the proof of concept. Obtain separate owner authorization if gathering evidence needs a throwaway build, dependency installation or a live service. At the end of technical discovery, present a go, revise or stop recommendation. Wait for explicit approval before implementing Foldr.

## Constraints throughout the work

- Keep local filesystem workflows usable offline without a cloud account, service or administrative privileges.
- Keep files, listings, local paths, device mappings and session state out of sync data. Sync only portable settings, and only with storage the user has chosen or authorized. If Foldr ever handles credentials, store them in the OS secure store.
- Bundle the privileged UI locally. Use a narrow, typed desktop command interface, restrictive capabilities and CSP. Validate input at the Rust boundary. Remote settings must never trigger privileged actions.
- Use one validated file operation path for menus, shortcuts and drag and drop. Require explicit conflict resolution before replacement. Use native Trash with a safe failure. Verify cross-volume copies before removing sources. Report partial failures accurately.
- Use isolated temporary fixtures for destructive testing. Validate macOS ARM64 from the earliest practical stage. Keep the design ready for Windows and sync without building either in the MVP. Validate Windows 11 x64 before its later release. Run safety checks before using real files.
- Keep the baseline small. Choose dependencies and paid services only after evidence and explicit owner approval for any paid service. Maintain the 0 CZK/year mandatory infrastructure target, with local operation available through sync outages.
