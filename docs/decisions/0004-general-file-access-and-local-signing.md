# 0004. Give general file access once and sign Foldr locally

Date: 2026-11-29  
Status: accepted

## Context

While testing stage 1, the owner asked to give Foldr general file access once, when it starts, instead of for each folder. Foldr's earlier ad-hoc signature also changed whenever its code changed. After one code change, macOS asked the test app for Downloads access again.

[Apple says](https://support.apple.com/guide/security/controlling-app-access-to-files-secddd1d86a6/web) that apps that need access to the whole disk must be added in System Settings. No way for an app to turn this on itself was found. The owner doesn't have a paid Apple developer membership.

## Decision

- **Access (D-11):** before opening any folders, Foldr explains how to turn on Full Disk Access and what it includes. The user turns it on in System Settings. They can choose **Not now** and still use Foldr.
- **Check:** Foldr tries to open the Trash folder, but never reads its contents. macOS has no official way to check, so this is only a hint and never blocks the user. An [Apple engineer advises](https://developer.apple.com/forums/thread/114452) against checking macOS's private permissions database.
- **Privacy:** the choice is saved in `device.json` on this Mac and is never synced.
- **Signing:** sign installed versions with the self-signed "Foldr Local Signing" certificate. It is in the owner's login keychain. It isn't marked as trusted, its private key can't be exported, and it is used only for Foldr.
- **Using the key (owner, 2026-12-28):** macOS asks for the password each time something signs with the key, and no app is always allowed. Otherwise, software already running in the owner's account could probably sign itself as Foldr and get its Full Disk Access. That attack wasn't tested. The cost is one question per install.
- **Installing:** `pnpm app:install` builds, signs and installs Foldr. It stops if Foldr is open, the installed app has a different ID, or the new version's identity doesn't match.

## Alternatives considered

- **Ask for common folders together:** gives less access, but shows several prompts and doesn't cover every protected place.
- **Keep asking as needed:** this is what the owner wanted to change.
- **Free Apple Account with an Apple Development certificate:** recommended by an [Apple engineer](https://developer.apple.com/forums/thread/707177), but the owner chose the option that doesn't need an account.
- **Paid Apple Developer Program:** not needed for personal use.
- **Keep the ad-hoc signature:** its identity changes whenever the code changes.

## Consequences

- Full Disk Access includes data from Mail, Messages, Safari and Time Machine backups. [Apple warns](https://support.apple.com/en-us/149699) that apps with this access can read, change, delete and export data without asking. From stage 2, Foldr can change files, so the file safety rules matter even more.
- Two test files with different code had the same identity when signed with the certificate. This doesn't prove that Full Disk Access stays on after an update. That needed a separate test. **Update, 2026-12-26:** access stayed on after the first real update (C-13).
- If the certificate is lost or expires on 2036-11-26, the owner will probably need to turn on access again. Don't create a new certificate without the owner's approval.
- Starting with macOS 27.3, Apple describes access to chosen folders for some apps. This hasn't been tested with Foldr. The Settings link may also open Privacy & Security instead of Full Disk Access.
- This certificate doesn't replace notarization. Review signing and access again before sharing Foldr.
