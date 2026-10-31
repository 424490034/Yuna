---
key: url.mr
title: mr:// 文档面
category: urlscheme
version: 2
description: GitLab MR diff 只读协议（mr://）的 system 段用法说明
---
mr://<host>/<group>/<project>/<iid>/diff — 读取 GitLab MR 变更文件清单；/diff/all 全量 unified diff，/diff/<i> 单文件（1 起）。
mr://<iid>/diff 短形按会话 git origin 解析项目。diff 经本地缓存（注记新鲜度）。需 glab CLI 在 PATH。
