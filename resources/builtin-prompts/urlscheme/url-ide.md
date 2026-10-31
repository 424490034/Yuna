---
key: url.ide
title: ide:// 文档面
category: urlscheme
version: 4
description: IDE 内置文档协议（ide://）的 system 段用法说明
---
ide:// — IDE 内置文档清单（内置提示词语料按分类分组）；ide://<key> — 读取单条文档正文。
文档 key 形如 agent.system.base（见清单）；用户覆盖生效时以覆盖文本为准。
grep/glob 的 path 可为内部 URL（如 ide://），在该资源作用域内匹配。
仅在需要了解本机 harness（内置提示词语料/能力清单）时再读取；日常任务直接按已有工具与技能执行，无需先浏览清单。
