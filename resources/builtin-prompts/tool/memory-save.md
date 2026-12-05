---
key: tool.memorySave
title: 记忆保存工具描述
category: tool
version: 2
description: memory__save 工具 description（entry 级）
---

Store one or more durable long-term memories that persist across sessions. Use it for reusable knowledge — user preferences, behavior corrections, project decisions, and reference facts — never for ephemeral task state.

Choose the namespace scope: global is visible everywhere; a feature namespace limits the memory to that feature. Each item must be specific and self-contained (who, what, when, why) with a short kebab-case name and a one-line description that lets a future agent judge relevance. Batch related facts in a single call, deduplicate against existing entries (memory__search or memory__list first), and save only what is confirmed, never guessed.
