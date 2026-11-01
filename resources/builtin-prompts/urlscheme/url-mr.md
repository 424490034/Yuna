---
key: url.mr
title: mr:// 文档面
category: urlscheme
version: 3
description: GitLab MR diff 只读协议（mr://）的 system 段用法说明
---
mr://<host>/<group>/<project>/<iid>/diff — 读取 GitLab MR 变更文件清单；/diff/all 全量 unified diff，/diff/<i> 单文件（1 起）。
mr://<iid>/diff 短形按会话 git origin 解析项目。diff 经本地缓存（注记新鲜度）。需 glab CLI 在 PATH。
抓取前校验目标 host 受信（gitlab.com / GITLAB_HOST / glab 配置 / 本仓库 git origin）；环境变量携带 GitLab 令牌时非受信 host 拒绝抓取。
