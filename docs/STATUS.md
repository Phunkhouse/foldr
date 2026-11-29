# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-11-29 by Claude Code

## Goal

Build stage 1 of the approved Mac MVP: browsing, without changing the user's files. This covers AC-01–AC-03, AC-07 and the non-tab parts of AC-08 in [SPEC.md](SPEC.md).

## State

- The Mac proof of concept is complete, with some known gaps. The owner approved stages 1–4 with Tauri ([decision 0002](decisions/0002-build-the-mac-app-with-tauri.md)). See [the results](POC_RESULTS.md).
- The owner said the native test app felt good. Real copy drag, ⌘-move, invalid drop and Esc worked. VoiceOver wasn't checked.
- macOS asked for Downloads access on the first run, and again after a code change.
- The owner accepted the exFAT limits (D-10). Sorting and copy and paste with Finder are now in the MVP, and Quick Look and network drives are not (D-09, AC-13).
- The starter pack setup is committed. Vikunja project `FLD` is the only backlog. No tasks were created or changed there.
- Stage 1 has been approved. No app code has been written yet.

## Next step

On the `feat/stage-1-browsing` branch, set up the app, its `verify` command and the CI workflow.

## Blockers and open questions

- **Owner decision before stage 3:** should moving items between Foldr and Finder with the clipboard stay out of the MVP? This is a proposal. AC-13 covers copying only.
- **Pending owner actions:** create the GitHub repository and provide its SSH alias. After the first app code and `verify` command exist, approve the first push, confirm the first hosted CI run, and set up branch protection. Without hosted CI, no pull request can be merged. Local stage 1 work can start without a remote.

## Last verified

- Command: none. The repository has no app code or `verify` command. Proof-of-concept checks are separate and are listed in [the results](POC_RESULTS.md).
- Revision: not applicable until there is app code
- Working tree: not applicable
- Result: local links and requirement IDs checked. App checks not run.
- Not run: app checks, because there is no app code. Hosted CI has not run because there is no remote or workflow.
