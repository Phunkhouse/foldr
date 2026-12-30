# Runbook

How to run, build and install Foldr. Add only commands that have been tested, and mark anything untested as unverified.

## Environments

The MVP runs only on the owner's Apple Silicon Mac. Run `pnpm app` for development (**unverified**). Foldr saves its settings in `~/Library/Application Support/app.foldr.desktop`. Development and installed copies share that folder, and only one open copy can use it. A second one says that Foldr is already open, and quits. To have both open, give the development copy its own folder with `FOLDR_DATA_DIR`:

```sh
FOLDR_DATA_DIR="$(mktemp -d)" pnpm app
```

Add `FOLDR_CLIPBOARD=foldr-test` to use a separate clipboard, so a test doesn't replace what you copied.

The throwaway proof of concept in `foldr-poc` is not a Foldr release.

## Deploy

Install only from an up-to-date `main`.

1. Run `. "$HOME/.cargo/env"` if Cargo isn't on the command path, then run `pnpm verify`.
2. Quit every copy of Foldr, then run `pnpm app:install`. It builds Foldr, signs it, installs it in Applications and keeps the earlier version in `.local/previous`. macOS asks to use the "Foldr Local Signing" key each time. Check that `codesign` is asking, then enter your Mac password and choose **Allow**, not Always Allow. If macOS asks when you aren't installing Foldr, choose **Deny**.
3. The first install of a version adds a local Git tag, such as `v0.2.0`. Publish it with the command the installer shows.
4. Open Foldr from Applications. The first time, it offers to set up Full Disk Access: open System Settings, click **+** and choose Foldr from Applications. Then quit and reopen Foldr. This access includes data from Mail, Messages, Safari and Time Machine backups. It's optional.
5. After an update, access should stay on because the certificate is the same. It did after the first update, on 2026-12-26 (C-13).

To test the installer without touching Applications, set `FOLDR_INSTALL_DIR` to a temporary folder. There, `FOLDR_SKIP_BUILD=1` uses the app that is already built. The certificate and access are explained in [decision 0004](decisions/0004-general-file-access-and-local-signing.md).

## Versions

The version is only in `package.json`. It shows in **Foldr → About Foldr**, and a number always means the same app. The owner agreed to this on 2026-12-28, starting with 0.2.0. Every build before that says 0.1.0.

- **Patch** (0.2.0 → 0.2.1): only fixes since the last installed version.
- **Minor** (0.2.1 → 0.3.0): something new.
- **1.0.0:** the trial has passed and the owner relies on Foldr every day.

The first PR that changes the app after an install raises the version. Later PRs before the next install share it, unless a patch must become a minor. `pnpm app:version` checks this, and `pnpm app:install` stops if the app changed and the version didn't, or if there are uncommitted changes. Changes to documents, scripts and CI don't need a new version.

Each installed app also records its exact commit:

```bash
/usr/libexec/PlistBuddy -c 'Print :FoldrCommit' /Applications/Foldr.app/Contents/Info.plist
```

## Roll back

This process is **unverified**. Quit Foldr, then replace `/Applications/Foldr.app` with `.local/previous/Foldr.app`. Each update replaces that saved version.

If the Mac loses power during an install, Foldr may be missing from Applications. Use the same saved version, or run `pnpm app:install` again. Then delete any hidden `.Foldr-old-*.app` or `.Foldr-new-*.app` left in Applications.

What an older app does with newer settings:

- **A higher format version:** it doesn't change the file. It uses default settings and shows a warning. All versions so far use format 1.
- **A choice it doesn't know, such as a new sort field:** 0.14.2 and later use the usual choice, or leave out an unknown sidebar place, and keep everything else. The unknown choice is lost the next time that file is saved.
- **The same in 0.14.1 and earlier:** they reset the whole file, show a warning and keep a copy named `.damaged-…`. Today this affects only 0.3.1 and earlier, which don't know the sort fields added in 0.4.0. They reset the open tabs if a tab uses one.

0.6.0 and earlier can read settings from 0.7.0, but they drop the icons and colors of pairs the next time they save settings.

## Secrets

The app has none, because the MVP has no accounts or cloud credentials.

The private key for the "Foldr Local Signing" certificate is in the owner's login keychain and can't be exported. The certificate expires on 2036-11-26. If it's lost, don't create another one without the owner's approval. A new one will probably require turning on access again.

No app may use this key without asking ([decision 0004](decisions/0004-general-file-access-and-local-signing.md)). If an install doesn't ask, Always Allow was probably chosen by mistake. To undo it, open Keychain Access, expand the certificate under My Certificates and open its private key. In Access Control, remove `codesign` from the always allowed apps, keep **Confirm before allowing access** selected and save.

CI has one: `CLAUDE_CODE_OAUTH_TOKEN`, used only by the Claude review in `.github/workflows/claude.yml`. It is set in the GitHub repository under Settings → Secrets and variables → Actions. To replace it, the owner runs `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN -R Phunkhouse/foldr`, and pastes the token when asked. Never put its value in a file, commit, pull request or chat.

## Vulnerable packages

GitHub's Dependabot alerts warn the owner about packages with known vulnerabilities. They don't open pull requests. The owner turns them on in the repository under Settings → Advanced Security. `pnpm audit` checks the web packages and pnpm itself at any time.

An alert about `glib` 0.18 can be dismissed: only the Linux version of Tauri uses it, and Foldr doesn't build for Linux. When updating a package, choose a release that is at least seven days old.

## Backup and restore

- Foldr saves three files: `settings.json` (preferences and pair names, without paths), `device.json` (each pair's folders on this Mac) and `session.json` (open folders and window position).
- The empty `foldr.lock` in the same folder shows macOS which open copy uses the settings. It stays there after Foldr quits and never needs to be deleted. Versions before 2026-12-27 don't check it.
- Before replacing a valid file, Foldr copies it to a `.bak` file. If a file is damaged, Foldr keeps a copy of it and uses the backup. If there is no usable backup, it uses default settings. Automated tests cover these cases.
- Foldr never overwrites a file with a higher format version. It uses default settings and doesn't save changes to that file. [Roll back](#roll-back) describes newer files with the same format version.
- Restoring settings by hand is **unverified**. Quit Foldr and copy the whole settings folder before changing anything.

## Incidents

Stage 1 must never change the user's files. If a test or the app may have affected a real file, stop all file operations and quit Foldr. Don't clean up or retry. Record the exact state and tell the owner.
