# Runbook

Foldr has a basic app window, but no release to install yet. Add only commands that have been tested, and mark anything untested as unverified.

## Environments

The MVP will run only on the owner's Apple Silicon Mac. Run `pnpm app` for development (**unverified**). The throwaway proof of concept in `foldr-poc` is not a Foldr release.

## Deploy

Not decided yet. The review proposes building the `.app` locally and installing it manually. This is unverified.

## Roll back

Not decided yet. Before the first personal release, decide how to return to an earlier app and handle any changes to its saved data.

## Secrets

None. The MVP has no accounts or cloud credentials.

## Backup and restore

Not applicable yet because the app doesn't exist. The proposed recovery plan for settings and interrupted file operations is in [the technical review](TECHNICAL_REVIEW.md#4-file-safety). It is unverified.

## Incidents

Not decided yet. If a test may have affected a real file, stop all file operations. Don't clean up or retry. Record the exact state and tell the owner.
