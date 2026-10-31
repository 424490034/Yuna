---
key: url.issue
title: issue:// 文档面
category: urlscheme
version: 3
description: GitHub issue 只读协议（issue://）的 system 段用法说明
---
issue://<N> / issue://<owner>/<repo>/<N> — 读取 GitHub issue（含评论）；issue:// 列当前仓库近期 issue。
列表参数 ?state=&limit=&author=&label=；?comments=0 抑制评论。单条经本地缓存（注记新鲜度；刷新失败降级缓存并警示）。需 gh CLI 在 PATH 且会话可解析 git origin。
单条详情含 URL 行与状态原因（state reason）；缓存行按 gh 凭据指纹分账户隔离。
