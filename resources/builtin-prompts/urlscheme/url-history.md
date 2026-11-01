---
key: url.history
title: history:// 文档面
category: urlscheme
version: 3
description: 会话历史转录协议（history://，只读）的 system 段用法说明
---
history:// — 会话历史索引（只读）：列出已注册会话及其转录入口（id/status/kind/parent/最近活动五列；索引同样含磁盘转录行并标注来源）。
history://<threadId> — 读取该会话的完整转录 markdown（Entry 标头含 Parent/Timestamp，消息体按结构化块渲染）。
history://current/full — 当前会话分支全量转录：压缩前原文、压缩边界（首个保留条目与压缩前 token 数）与摘要卡按分支顺序内联，不折叠。
history://current/compacted — 当前会话分支折叠视图：压缩区间折叠为摘要，与模型上下文同口径。
大转录用行选择器分页读取：history://current/full:1-200 或 history://<threadId>:1-200（:raw 保留原样行）。
磁盘上的会话文件同样以格式化 markdown 返回（不是原始 JSONL）；运行中尚未落盘的会话给出起始时间占位。
需要回顾早期会话内容、工具调用与上下文压缩前的原文时使用（当前会话上下文只含压缩后的视图）。
