#!/bin/bash
# Builds Foldr, signs it with the local certificate and installs it in Applications.
# The same certificate gives each version the same identity, so macOS can recognize updates.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"

IDENTITY="Foldr Local Signing"
BUNDLE_ID="app.foldr.desktop"
# Tests can install to a temporary folder instead.
FOLDER="${FOLDR_INSTALL_DIR:-/Applications}"
APP="$FOLDER/Foldr.app"
NEW="$FOLDER/.Foldr-new-$$.app"
OLD_APP="$FOLDER/.Foldr-old-$$.app"
PREVIOUS=".local/previous/Foldr.app"
# A test must not replace the real earlier version.
if [[ -n "${FOLDR_INSTALL_DIR:-}" ]]; then PREVIOUS="$FOLDER/previous/Foldr.app"; fi
BUILT="${CARGO_TARGET_DIR:-src-tauri/target}/release/bundle/macos/Foldr.app"

fail() {
  echo "Not installed: $1" >&2
  exit 1
}
plist() { /usr/libexec/PlistBuddy -c "Print :$2" "$1/Contents/Info.plist" 2>/dev/null || true; }
bundle_id() { plist "$1" CFBundleIdentifier; }
requirement() { codesign -d -r- "$1" 2>&1 | sed -n 's/^.*designated => //p'; }
stop_if_open() {
  # Every copy uses the same settings, so an older copy could overwrite newer ones.
  if pgrep -f 'Foldr\.app/Contents/MacOS/foldr' >/dev/null; then fail "quit Foldr, then try again."; fi
}
clean_up() {
  # If installing stopped halfway, put the earlier version back.
  if [[ -e "$OLD_APP" && ! -e "$APP" ]]; then mv "$OLD_APP" "$APP"; fi
  rm -rf "$NEW"
}
trap clean_up EXIT

security find-identity -p codesigning | grep -qF "\"$IDENTITY\"" ||
  fail "the \"$IDENTITY\" certificate isn't in your keychain. Don't create a new one without checking docs/runbook.md."
[[ -d "$FOLDER" && ! -L "$APP" ]] || fail "$APP can't be replaced safely."
if [[ -e "$APP" && "$(bundle_id "$APP")" != "$BUNDLE_ID" ]]; then fail "$APP is a different app."; fi
stop_if_open

VERSION="$(node -p 'require("./package.json").version')"
COMMIT="$(git rev-parse HEAD)"
if [[ -z "${FOLDR_INSTALL_DIR:-}" ]]; then
  # A version number and a commit must say exactly what is installed.
  [[ -z "$(git status --porcelain)" ]] || fail "commit or remove your changes first."
  [[ "${FOLDR_SKIP_BUILD:-}" != 1 ]] || fail "FOLDR_SKIP_BUILD only works with FOLDR_INSTALL_DIR."
  bash scripts/check-version.sh || fail "the version must change first."
else
  COMMIT="$COMMIT-test"
fi

if [[ "${FOLDR_SKIP_BUILD:-}" != 1 ]]; then pnpm app:build; fi
[[ "$(bundle_id "$BUILT")" == "$BUNDLE_ID" ]] || fail "the built app has the wrong ID."
[[ "$(plist "$BUILT" CFBundleShortVersionString)" == "$VERSION" ]] || fail "the built app isn't version $VERSION."
/usr/libexec/PlistBuddy -c 'Delete :FoldrCommit' "$BUILT/Contents/Info.plist" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :FoldrCommit string $COMMIT" "$BUILT/Contents/Info.plist"

# The app has no separate code to sign. Don't contact Apple's timestamp server.
codesign --force --options runtime --timestamp=none --entitlements src-tauri/Entitlements.plist --sign "$IDENTITY" "$BUILT"
codesign --verify --strict --deep "$BUILT"
[[ "$(requirement "$BUILT")" == "identifier \"$BUNDLE_ID\" and certificate leaf = "* ]] ||
  fail "the new version's identity isn't tied to the certificate."
if [[ -e "$APP" ]]; then
  OLD="$(requirement "$APP")"
  if [[ "$OLD" == *"certificate leaf"* ]] && ! codesign --verify -R="$OLD" "$BUILT"; then
    fail "macOS wouldn't recognize this as an update. Check the certificate before installing it."
  fi
fi

ditto "$BUILT" "$NEW"
codesign --verify --strict --deep "$NEW"
stop_if_open
if [[ -e "$APP" ]]; then
  mkdir -p "$(dirname "$PREVIOUS")"
  # Keep the older backup until the new one is complete.
  rm -rf "$PREVIOUS.new"
  ditto "$APP" "$PREVIOUS.new"
  rm -rf "$PREVIOUS"
  mv "$PREVIOUS.new" "$PREVIOUS"
  mv "$APP" "$OLD_APP"
  mv "$NEW" "$APP" || fail "the new version couldn't be moved into place. The earlier version is put back."
  rm -rf "$OLD_APP"
  echo "The earlier version is in $PREVIOUS"
else
  mv "$NEW" "$APP"
fi
echo "Installed Foldr $VERSION ($COMMIT) in $APP"
if [[ -z "${FOLDR_INSTALL_DIR:-}" ]] && ! git rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null; then
  if git tag "v$VERSION"; then
    echo "Tagged v$VERSION. To publish the tag: git push origin v$VERSION"
  else
    echo "Foldr is installed, but the tag v$VERSION couldn't be added." >&2
  fi
fi
