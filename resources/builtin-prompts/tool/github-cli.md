---
key: tool.githubCli
title: GitHub CLI 工具描述
category: tool
version: 2
description: GitHub CLI 只读工具共享描述
---

Inspect GitHub remote facts through the locally installed `gh` CLI. This integration is read-only: it can view pull requests and their diffs, check CI status, inspect Actions runs, run global searches, and summarize repositories. Use it whenever an answer depends on GitHub-hosted state (pull request status, review discussion, CI results, repository metadata) instead of guessing or relying on memory.

The `repo` parameter uses the `owner/repo` format (qualify the host as `host/owner/repo` for a repository outside the default GitHub instance); when it is omitted, the current repository is used.

For a GitHub-hosted repository file, use the CLI's repository view instead of `curl`/`wget` or `raw.githubusercontent.com` URLs.

If `gh` is not installed or not authenticated, report that clearly and point the user to install `gh` and run `gh auth login` before retrying. Do not fabricate GitHub data.
