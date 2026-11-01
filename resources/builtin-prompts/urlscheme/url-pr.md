---
key: url.pr
title: pr:// 文档面
category: urlscheme
version: 4
description: GitHub PR 只读协议（pr://）的 system 段用法说明
---
pr://<N> / pr://<owner>/<repo>/<N> — 读取 GitHub PR（含评论与 diff 指引）；pr:// 列近期 PR。
PR diff 三态：pr://<N>/diff（文件清单）、/diff/all（全量 unified diff）、/diff/<i>（单文件，1 起）；追加 ?at=<fetchedAt> 可钉住缓存代次快照。超限大 PR 自动降级为文件级接口重组 diff，无 patch 文件（二进制/单文件过大）标记 patch unavailable。
列表参数 ?state=&limit=&author=&label=；?comments=0 抑制评论。单条/diff 经本地缓存（注记新鲜度）。需 gh CLI 在 PATH。
单条详情含 URL 行、评审决议与合并状态、文件预览（前 50 条）、Reviews 段与行内评审评论段（分页拉取，坏项跳过不截断分页）。
