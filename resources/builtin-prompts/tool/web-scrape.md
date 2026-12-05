---
key: tool.webScrape
title: 精选站点结构化抓取工具描述
category: tool
version: 2
description: web_scrape 工具入口描述
---

Extract high-quality structured body text from curated sites: arXiv, npm, PyPI, GitHub, MDN, Stack Overflow, Wikipedia, Hacker News, crates.io, NuGet, PubMed, Semantic Scholar, bioRxiv, Crossref, Open Library, Reddit, and YouTube. Other sites automatically fall back to generic page extraction.

Use this tool when you already know the exact URL and need clean, structured content rather than a raw page dump. When you only have a topic or question, call `web__search` first; when a general fetch of an ordinary page is enough, use `web__fetch`. Choose this tool when the site's structured body (paper abstract, package metadata, issue or pull request text, documentation article, discussion thread) matters.

Prefer these primary sources over summaries and aggregators. In your final answer you must cite the source URLs you used.
