---
key: url.pr.reference
title: pr:// 长尾语法参考
category: urlscheme
version: 1
description: pr:// 的 diff 三态、快照锚点与缓存口径，按需经 help://read/urls 读取
---
PR diff 三态：pr://<N>/diff（文件清单）、/diff/all（全量 unified diff）、/diff/<i>（单文件，1 起）；追加 ?at=<fetchedAt> 钉住缓存代次快照。超限大 PR 自动降级为文件级接口重组 diff，无 patch 文件标记 patch unavailable。列表支持 ?state=&limit=&author=&label=，?comments=0 抑制评论；单条/diff 经本地缓存并注记新鲜度。
