# 0003. Publish the source under PolyForm Strict

Date: 2026-12-10  
Status: accepted

## Context

Foldr's Rust code needs a Mac in CI, and CI must not cost any money. While the repository was private, Mac runs used GitHub's included $12 a month. Standard GitHub-hosted runners are free for public repositories. The owner is fine with people seeing the code, but doesn't want to make it open source.

## Decision

- Make the GitHub repository public.
- License it under the [PolyForm Strict License 1.0.0](../../LICENSE.md). It allows noncommercial use, but not changes or sharing. It is not an open-source license.
- Use only standard GitHub-hosted runners, never a self-hosted one, because anyone can open a pull request.

## Alternatives considered

- **Stay private with Budget-conscious CI:** the code stays hidden, but checks run less often and stop when the included amount runs out.
- **Run CI on the owner's Oracle server:** it can run only the Linux jobs. The Mac job is almost all of the cost.
- **Public with an "all rights reserved" notice:** simplest, but gives people no permission to run Foldr. The owner chose PolyForm Strict instead.

## Consequences

- Every commit, pull request and CI log is public, so none may contain secrets or personal data.
- This is hard to undo. Copies and forks made while the repository is public can remain after it becomes private again.
- If the repository becomes private again, ask the owner about the CI strategy, because Mac runs would use the included amount.
- Changing the license or visibility, or adding a self-hosted runner, needs the owner's approval.
