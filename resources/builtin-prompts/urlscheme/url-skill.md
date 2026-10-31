---
key: url.skill
title: skill:// 文档面
category: urlscheme
version: 3
description: 技能读取协议（skill://）的 system 段用法说明
---
skill://<name> — 读取技能 SKILL.md 全文；skill://<name>/<path> 读取技能目录内相对路径资源。
命名空间化技能（如插件技能 `<ns>/<name>`）用 `skill://<ns>/<path...>` 寻址：首段与技能名拼合精确匹配，命中命名空间技能后其余段为技能内路径；未命中命名空间时按裸技能名解读。
匹配到技能时必须先 read skill://<name> 获取正文再执行。
未被本地技能占用的 skill:// URI 若由 MCP server 广播具体资源，将自动路由到该资源（本地技能恒优先；该兜底仅精确匹配已广播的资源 URI，不做 URI 模板匹配）。
URI 模板（如 notes://item/{id}）只经显式 `mcp://` 读取参与匹配；skill:// 不做模板展开。
