---
key: url.local
title: local:// 文档面
category: urlscheme
version: 2
description: 会话 scratch 空间协议（local://）的 system 段用法说明
---
local:// — 会话级 scratch 空间（跨轮留存）：local:// 列出文件，local://<path> 读取。
write local://<path> 落盘大型中间产物（计划草稿、子代理交接数据等），plan 模式下仍可写。
local://<N>.log — 命令超长输出自动溢出落盘；读取时 :N-M 取行区间，:raw 原样输出，:raw:N-M 精确行区间。
