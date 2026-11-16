---
key: url.ssh
title: ssh:// 文档面
category: urlscheme
version: 3
description: 远程 SSH 主机读写协议（ssh://）的 system 段用法说明
---
ssh://<profile>/<远程路径> — 读取远端文件内容（目录给单层列表）；write 同样可用：经 SFTP 上传写回远端文件（exec 档审批），并非只读。
裸 `ssh://`（或 `ssh:///`）不带 host 时列出全部已配置 SSH 主机的索引清单。
