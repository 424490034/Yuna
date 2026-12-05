---
key: tool.memoryList
title: 记忆列表工具描述
category: tool
version: 2
description: memory__list 工具 description（entry 级）
---

Browse the long-term memory index as metadata entries (id, namespace, name, description, type, timestamps), optionally filtered by namespace.

Use it to see what is already stored, to check for duplicates before saving, or to obtain the id needed by memory__delete. It does not return memory bodies; to read the full content, use memory_read with the note filename from the memory index.
