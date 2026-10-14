---
key: runtime.continuation.inlineEdit
title: 续跑提示·修改载荷未通过 edit 工具发起
category: runtime
version: 1
description: 模型把文件修改载荷写进正文却未调用 edit 工具时的定向续跑提示
---

你把文件修改载荷（`*** Edit File` / `*** Find` / `*** Replace` 行头格式）写进了正文，但没有调用 edit 工具，因此修改并未生效。请立即改用 edit 工具重新发起这些修改：把同样的载荷作为 edit 工具的入参传给它，不要再仅用正文描述。
