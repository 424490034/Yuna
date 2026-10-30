---
key: tool.webSearch
title: 网络搜索工具描述
category: tool
version: 2
description: web__search 工具入口描述
---

Search the web for information you do not already have. Use this tool when you only have a topic or a question. When the URL is already known, or the data is programmatic (JSON, plain text, an API endpoint), use `web__fetch` instead.

Query operators:
- `site:` / `-site:` limit or exclude a domain.
- `after:` / `before:` bound results by date (`YYYY-MM-DD`).
- `inurl:` / `intitle:` match words in the URL or page title.
- `filetype:` restrict results to a file type.
- `"phrase"` matches an exact phrase.
- `-term` excludes a term.
- `OR` matches either term.

Prefer primary sources (official documentation, papers, announcements, first-party data) over summaries and aggregators. You may call this tool multiple times with different queries to broaden coverage. Each query must be self-contained: never use pronouns or references that depend on earlier messages; restate the topic in full.

In your final answer you MUST cite the sources you used, by URL.
