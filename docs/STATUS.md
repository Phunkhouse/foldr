# Status

Rewritten, not appended, at every handoff and whenever the state changes materially. Under one page; history lives in Git.

Updated: 2026-11-29 by Claude Code

## Goal

Run the approved Mac proof of concept, then help the owner decide whether to build the MVP in [SPEC.md](SPEC.md).

## State

- Product discovery, the UI prototype direction and the Mac technical review are complete.
- The repository uses the starter pack's MVP profile. Vikunja project `FLD` is the only backlog.
- The proof of concept is approved and in progress in the separate `foldr-poc` folder. Rust is installed. No safety tests have run.
- The Foldr app has not been approved or started.

## Next step

Build and run the file-safety tests on generated files and disposable disks. Stop if one fails.

## Blockers and open questions

- The owner needs to approve any macOS prompt for a protected folder and, after seeing the results, decide whether to build the app.
- The owner still needs to decide on sorting, and whether Finder copy/paste, Quick Look or network drives are essential.
- **Pending owner actions:** create the GitHub repository and provide its SSH alias. After the first app code and `verify` command exist, approve the first push, confirm the first hosted CI run, and set up branch protection. Without hosted CI, no pull request can be merged.

## Last verified

- Command: none. There is no app code or `verify` command.
- Revision: not applicable
- Working tree: not applicable
- Result: not run
- Not run: app checks, because there is no app code. Hosted CI has not run because there is no remote or workflow.
