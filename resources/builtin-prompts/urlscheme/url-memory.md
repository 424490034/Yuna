---
key: url.memory
title: memory:// 文档面
category: urlscheme
version: 2
description: 记忆读取协议（memory://）的 system 段用法说明
---
memory://root — 读取记忆摘要；memory://root/<path> 读取记忆根内文件（记忆根位于当前工作区 .yuna/memory）。
memory.backend=mnemopi 时可用 memory://<memory-id> 读取完整记忆行（id 来自 recall 结果；返回 YAML 元数据头 + 正文的 markdown 文档）。
仅 local 后端提供文件记忆读法；其他后端请用 recall/reflect 检索。
