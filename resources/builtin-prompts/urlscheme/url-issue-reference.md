---
key: url.issue.reference
title: issue:// 长尾语法参考
category: urlscheme
version: 1
description: issue:// 的列表参数、评论开关与缓存口径，按需经 help://read/urls 读取
---
issue:// 与 issue://<owner>/<repo> 列出近期 issue，支持 ?state=&limit=&author=&label=；?comments=0 抑制评论。单条经本地缓存并注记新鲜度，刷新失败降级缓存并警示；缓存按凭据指纹分账户隔离。需 gh CLI 在 PATH 且会话可解析 git origin。
