---
key: url.ssh
title: ssh:// 文档面
category: urlscheme
version: 2
description: 远程 SSH 主机读写协议（ssh://）的 system 段用法说明
---
ssh://<profile>/<远程路径> — 读取远端文件内容（目录给单层列表）；write 同样可用：经 SFTP 上传写回远端文件（exec 档审批），并非只读。
profile 为终端配置的 SSH 连接名（见终端面板）；仅按名寻址已配置的 Profile 目标，不接受 user@/端口覆盖，未配置的任意目的地请改用 shell 命令。
路径 `/~` 与 `/~/...` 展开为该连接账号的远端 HOME（`/~user` 具名用户路径不支持）。
远端须以 POSIX 语义寻址：`/` 分隔的绝对路径；读取仅接受 UTF-8 文本且单文件 ≤1 MiB（超限/二进制/特殊文件显式拒绝，改用 sshfs 挂载或远端 shell 命令）。
远端资源不可本地定位（无本地后备路径），搜索走虚拟资源通道。
