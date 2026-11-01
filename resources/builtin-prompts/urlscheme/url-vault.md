---
key: url.vault
title: vault:// 文档面
category: urlscheme
version: 2
description: Obsidian 库读写协议（vault://）的 system 段用法说明
---
vault:// — Obsidian 库列表；vault://<vault>/<path> 读文件（尾斜杠列目录），vault://_/ 活动库。
文件 op（带路径）：outline/backlinks/links/tags/properties/tasks/wordcount/history/base（base 需 view=）。
库 op：search（需 q=，可选 path=/limit=/case）/daily/daily-path/tag/tasks/tags/orphans/deadends/recents/unresolved/bases/bookmarks/templates/aliases/properties/property（property 需 name= 与 path=）。
write vault://<vault>/<path> 写入笔记（workspace 变更需审批）。需 Obsidian CLI 且设置开启 agent.vaultTools。
