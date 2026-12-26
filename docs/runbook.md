# Runbook

Foldr has a basic app window, but no release to install yet. Add only commands that have been tested, and mark anything untested as unverified.

## Environments

The MVP will run only on the owner's Apple Silicon Mac. Run `pnpm app` for development (**unverified**). Foldr saves its settings in `~/Library/Application Support/app.foldr.desktop`. Development and installed copies share that folder, so give a development copy its own one with `FOLDR_DATA_DIR`:

```sh
FOLDR_DATA_DIR="$(mktemp -d)" pnpm app
```

The throwaway proof of concept in `foldr-poc` is not a Foldr release.

## Deploy

Not decided yet. The review proposes building the `.app` locally and installing it manually. This is unverified.

## Roll back

Not decided yet. Before the first personal release, decide how to return to an earlier app and handle any changes to its saved data.

## Secrets

The app has none, because the MVP has no accounts or cloud credentials.

CI has one: `CLAUDE_CODE_OAUTH_TOKEN`, used only by the Claude review in `.github/workflows/claude.yml`. It is set in the GitHub repository under Settings → Secrets and variables → Actions. To replace it, the owner runs `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN -R Phunkhouse/foldr`, and pastes the token when asked. Never put its value in a file, commit, pull request or chat.

## Backup and restore

- Foldr saves three files: `settings.json` (preferences and pair names, without paths), `device.json` (each pair's folders on this Mac) and `session.json` (open folders and window position).
- Before replacing a valid file, Foldr copies it to a `.bak` file. If a file is damaged, Foldr keeps a copy of it and uses the backup. If there is no usable backup, it uses default settings. Automated tests cover these cases.
- Foldr never overwrites a file saved by a newer version. It uses default settings and doesn't save changes to that file.
- Restoring settings by hand is **unverified**. Quit Foldr and copy the whole settings folder before changing anything.

## Incidents

Not decided yet. If a test may have affected a real file, stop all file operations. Don't clean up or retry. Record the exact state and tell the owner.
