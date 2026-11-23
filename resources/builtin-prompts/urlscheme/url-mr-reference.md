---
key: url.mr.reference
title: mr:// 长尾语法参考
category: urlscheme
version: 1
description: mr:// 的完整路径、diff 子路径与受信校验，按需经 help://read/urls 读取
---
mr://<host>/<group>/<project>/<iid>/diff 读取指定项目；/diff/all 全量 unified diff，/diff/<i> 单文件（1 起）。mr://<iid>/diff 短形按会话 git origin 解析项目。抓取前校验目标 host 受信（gitlab.com / GITLAB_HOST / glab 配置 / 本仓库 git origin）；环境变量携带 GitLab 令牌时非受信 host 拒绝抓取。
