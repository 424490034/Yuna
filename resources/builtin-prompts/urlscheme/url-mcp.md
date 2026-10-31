---
key: url.mcp
title: mcp:// 文档面
category: urlscheme
version: 3
description: MCP 资源读取协议（mcp://）的 system 段用法说明
---
mcp://<resource-uri> — 读取 MCP server 广播的资源。
无对应处理器的自定义 scheme URI（如 server 广播的原生资源地址）也会自动路由到广播它的 MCP server。
URI 模板（如 notes://item/{id}）同样参与匹配；读取失败时错误信息会列出全部可用资源与模板。
模板匹配只发生在显式 `mcp://` 读取路径；skill:// 未知名兜底仅精确匹配已广播的具体资源 URI，不做模板匹配。
