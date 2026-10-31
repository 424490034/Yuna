---
key: url.out
title: out:// 文档面
category: urlscheme
version: 3
description: 回合中回复通道（out://）的 system 段用法说明
---
out://：write Markdown（≤64 KiB）向用户展示回合中回复，不结束当前回合；用于任务中途回答提问或按要求汇报进度后继续工作。
仅主会话可用；子代理不可用。读取 out:// 不被允许（write-only）。
bash 输出可经 `> out://` / `>> out://` 重定向投递，回复展示为对话中的 assistant 文本（正常不随命令结果回显；线程无注入缝时兜底回显）；仅主会话可用，同样 64 KiB 上限。
