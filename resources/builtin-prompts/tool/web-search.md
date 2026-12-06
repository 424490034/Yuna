---
key: tool.webSearch
title: 网络搜索工具描述
category: tool
version: 3
description: web__search 工具入口描述
---

Find current information beyond the model's knowledge cutoff when you only have a topic or a question. When you already know the URL, or the data is programmatic (JSON, plain text, an API endpoint), read it directly with `web__fetch` instead of searching.

Query operators (Google-style; every provider supports these):
- `site:` / `-site:` limit or exclude a domain.
- `after:` / `before:` bound results by date (`YYYY-MM-DD`).
- `inurl:` / `intitle:` match words in the URL or page title.
- `filetype:` restrict results to a file type.
- `"phrase"` matches an exact phrase.
- `-term` excludes a term.
- `OR` matches either term.
- X/Twitter: `site:x.com` plus `from:<handle>` targets an account. Hacker News: `site:news.ycombinator.com`.

Map each constraint to a provider's native filter when one exists; otherwise apply it leniently to the results. If a constraint matches nothing, relax it and report the relaxation — never return zero results just because a filter was too strict.

Prefer primary sources (official documentation, papers, announcements, first-party data) over summaries and aggregators, and corroborate key claims with multiple sources. You may call this tool multiple times with different queries to broaden coverage. Each query must be self-contained: never use pronouns or references that depend on earlier messages; restate the topic in full.

In your final answer you MUST cite the sources you used, by URL.
