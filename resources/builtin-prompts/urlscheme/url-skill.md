---
key: url.skill
title: skill:// 文档面
category: urlscheme
version: 2
description: 技能读取协议（skill://）的 system 段用法说明
---
skill://<name> — 读取技能 SKILL.md 全文；skill://<name>/<path> 读取技能目录内相对路径资源。
匹配到技能时必须先 read skill://<name> 获取正文再执行。
未被本地技能占用的 skill:// URI 若由 MCP server 广播，将自动路由到该资源（本地技能恒优先）。
