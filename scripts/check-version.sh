#!/bin/bash
# Stops if the app has changed since the version in package.json was installed.
# `pnpm app:install` tags each version it installs, such as v0.2.0, so a number always means the same app.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="$(node -p 'require("./package.json").version')"
if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "The version in package.json must look like 1.2.3, not \"$VERSION\"." >&2
  exit 1
fi
if ! git rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null; then
  echo "Foldr $VERSION hasn't been installed yet."
  exit
fi
# These files don't change the app itself.
CHANGED="$(git diff --name-only "refs/tags/v$VERSION" -- . ':!docs' ':!*.md' ':!.github' ':!scripts')"
if [[ -n "$CHANGED" ]]; then
  echo "The app has changed since $VERSION was installed. Raise the version in package.json." >&2
  echo "$CHANGED" >&2
  exit 1
fi
echo "The app is the same as the installed $VERSION."
